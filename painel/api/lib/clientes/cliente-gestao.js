// CardGraf SG — cliente do sistema de gestão (lojas/status). Camada de
// infraestrutura: login com cookie em cache, listagem paginada e
// atualização de loja, sempre convertendo pelo DTO de loja. Quem decide
// fila, marcação e troca de mensagem são os serviços.
// --- Guia de estudo (Lote 3, clientes) ---
// Para que serve: é a única peça do painel que fala com o sistema
// de gestão da prospecção (o cadastro de lojas, que mora fora, na
// Cloudflare): faz login, lista lojas paginando e atualiza campos
// de uma loja (status, observações).
// Quem chama: server.js monta uma vez (criarClienteGestao(config))
// e entrega pronto aos serviços — servico-painel.js (fila, troca de
// mensagem em massa), servico-resposta-automatica.js (achar e
// marcar a loja que respondeu) e servico-saude.js (saude). A tela
// nunca fala com a gestão direto, e a senha da gestão nunca desce
// para o navegador.
// O que ele chama: http/http-json.js (buscarJSON, com timeout),
// dto/dto.js (listaLojasGestaoDTO converte/valida a resposta crua)
// e http/erros.js (erro nomeado).
// Ele NÃO decide regra: quem escolhe a fila, quando marcar
// 'Mensagem enviada' e o que fazer com falha é o serviço; aqui só
// executa a chamada e devolve o dado já convertido ou o erro.
'use strict';

const { buscarJSON } = require('../http/http-json');
const { ErroAplicacao } = require('../http/erros');
const { listaLojasGestaoDTO } = require('../dto/dto');

// criarClienteGestao(config)
// Recebe: config (endereço da gestão, usuário e senha vindos do
// .env da VPS). Devolve: { login, listarLojas, atualizarLoja,
// saude }. Exemplo: const gestao = criarClienteGestao(config);
// depois gestao.listarLojas({ status: 'Não contatado' }).
// cookie/cookieAte são o cache da sessão da gestão, guardados no
// fechamento (closure): só este cliente enxerga o cookie, ele não
// é gravado em banco nem logado — é credencial, como uma senha
// temporária.
function criarClienteGestao(config) {
  let cookie = '';
  let cookieAte = 0;

  // login()
  // Recebe: nada. Devolve: o cookie de sessão da gestão (texto).
  // Exemplo: primeira listagem faz login; as seguintes reusam o
  // cookie em cache por até 10 minutos, sem bater na gestão à toa.
  // Porquê Origin/Referer no pedido: a gestão recusa login vindo
  // de outra origem (proteção dela contra CSRF); mandar os
  // cabeçalhos dela mesma é o que o navegador faria. Falha de login
  // vira erro 502 nomeando as variáveis do .env para conferir —
  // sem mostrar usuário nem senha. Resposta 200 sem cookie também
  // é erro nomeado: seguir sem sessão só geraria 401 confuso depois.
  // Só o trecho antes do ';' do set-cookie é guardado (o par
  // nome=valor); atributos como Path/Expires não vão no pedido.
  async function login() {
    if (cookie && Date.now() < cookieAte) return cookie;
    const r = await buscarJSON(`${config.gestaoUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json',
        Origin: config.gestaoUrl, Referer: config.gestaoUrl + '/' },
      body: JSON.stringify({ usuario: config.gestaoUsuario,
        senha: config.gestaoSenha }),
    }, 15000, 'o sistema de gestão');
    if (r.status !== 200) {
      throw new ErroAplicacao(
        `Login no sistema de gestão falhou (HTTP ${r.status}). ` +
        'Confira GESTAO_USUARIO/GESTAO_SENHA no .env da VPS.', 502);
    }
    cookie = (r.headers.get('set-cookie') || '').split(';')[0];
    if (!cookie) {
      throw new ErroAplicacao(
        'Sistema de gestão não devolveu cookie de sessão.', 502);
    }
    cookieAte = Date.now() + 10 * 60000;
    return cookie;
  }

  // listarLojas(params)
  // Recebe: filtros da gestão (ex.: { status: 'Não contatado' }).
  // Devolve: a lista de lojas já convertida pelo DTO, juntando
  // todas as páginas. Exemplo: a fila do painel pede as não
  // contatadas e recebe a lista inteira de uma vez.
  // Porquê paginar de 100 em 100 com teto de 20 páginas: a gestão
  // entrega paginado; o teto (2.000 lojas) impede um laço infinito
  // se a gestão responder páginas sem fim e trava o painel.
  // 401 no meio limpa o cookie em cache e lança erro nomeado
  // ('sessão expirou; tente de novo'): a próxima chamada refaz o
  // login sozinha, em vez de repetir o cookie morto para sempre.
  // Não tenta de novo sozinho aqui de propósito: quem chama decide
  // se repete, para não esconder falha da gestão em laço silencioso.
  async function listarLojas(params) {
    const sessao = await login();
    const itens = [];
    let pagina = 1;
    let paginas = 1;
    do {
      const qs = new URLSearchParams(
        { ...params, tamanho: '100', pagina: String(pagina) });
      const r = await buscarJSON(`${config.gestaoUrl}/api/lojas?${qs}`,
        { headers: { Cookie: sessao } }, 15000, 'o sistema de gestão');
      if (r.status === 401) {
        cookie = '';
        throw new ErroAplicacao(
          'Sessão do sistema de gestão expirou; tente de novo.', 502);
      }
      if (r.status !== 200) {
        throw new ErroAplicacao(
          `Busca de lojas falhou (HTTP ${r.status}).`, 502);
      }
      const lista = listaLojasGestaoDTO(r.corpo);
      itens.push(...lista.itens);
      paginas = lista.paginas;
      pagina++;
    } while (pagina <= paginas && pagina <= 20);
    return itens;
  }

  // Atualiza campos de uma loja. Devolve o status HTTP para quem chama
  // decidir (troca em massa conta falhas loja a loja).
  // atualizarLoja(id, campos)
  // Recebe: o id da loja e os campos a mudar (ex.: { status:
  // 'Mensagem enviada', observacoes: '...' }). Devolve: só o status
  // HTTP (número), sem lançar erro por recusa. Exemplo: a troca de
  // mensagem em massa conta quantas lojas falharam loja a loja.
  // Porquê devolver o status em vez de lançar: numa operação em
  // massa, uma loja recusada não pode derrubar as outras — quem
  // chama conta e relata. Já falha de rede/timeout lança pelo
  // buscarJSON, porque aí nada se sabe sobre a loja. O id vai com
  // encodeURIComponent: id com caractere estranho não quebra a URL
  // nem vira outro caminho.
  async function atualizarLoja(id, campos) {
    const sessao = await login();
    const r = await buscarJSON(
      `${config.gestaoUrl}/api/lojas/${encodeURIComponent(id)}`, {
        method: 'PUT',
        headers: { Cookie: sessao, 'Content-Type': 'application/json' },
        body: JSON.stringify(campos),
      }, 15000, 'o sistema de gestão');
    return r.status;
  }

  // Saúde para o painel: qualquer resposta HTTP do sistema de gestão
  // (Cloudflare) prova que ele está no ar; não faz login só para isso.
  // saude()
  // Recebe: nada. Devolve: { alcancavel, detalhe } e, sem endereço
  // configurado, também naoConfigurado true. Exemplo: o cartão de
  // Saúde mostra 'sistema de gestão respondendo'.
  // Porquê não fazer login só para testar: saúde é consulta
  // frequente e barata; qualquer resposta HTTP abaixo de 500 (até
  // um 404 da página inicial) prova que o serviço está no ar, sem
  // gastar sessão nem expor a senha à toa. Sem contato vira
  // alcancavel false, nunca exceção: saúde relata, não derruba.
  async function saude() {
    if (!config.gestaoUrl) {
      return { alcancavel: false, naoConfigurado: true,
        detalhe: 'sistema de gestão não configurado' };
    }
    try {
      const r = await buscarJSON(`${config.gestaoUrl}/`, {}, 8000,
        'o sistema de gestão');
      return { alcancavel: r.status < 500,
        detalhe: r.status < 500 ? 'sistema de gestão respondendo'
          : `sistema de gestão respondeu HTTP ${r.status}` };
    } catch {
      return { alcancavel: false, detalhe: 'sem contato com o sistema de gestão' };
    }
  }

  return { login, listarLojas, atualizarLoja, saude };
}

// Exporta só a fábrica: cookie e senha ficam dentro do fechamento
// do cliente criado, fora do alcance de quem importa.
module.exports = { criarClienteGestao };
