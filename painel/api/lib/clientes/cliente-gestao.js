// CardGraf SG — cliente do sistema de gestão (lojas/status). Camada de
// infraestrutura: login com cookie em cache, listagem paginada e
// atualização de loja, sempre convertendo pelo DTO de loja. Quem decide
// fila, marcação e troca de mensagem são os serviços.
'use strict';

const { buscarJSON } = require('../http/http-json');
const { ErroAplicacao } = require('../http/erros');
const { listaLojasGestaoDTO } = require('../dto/dto');

function criarClienteGestao(config) {
  let cookie = '';
  let cookieAte = 0;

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

module.exports = { criarClienteGestao };
