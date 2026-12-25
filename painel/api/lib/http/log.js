// CardGraf SG — log estruturado do painel, sem segredo e sem conteúdo
// de mensagem (regra 38 de docs/REGRAS.md).
//
// Formato único: [componente] mensagem. Quem chama passa só motivo,
// status e identificador mascarado — nunca senha, chave, token, telefone
// inteiro nem o texto que o cliente mandou. Centralizar aqui é o que
// garante que nenhum log novo fuja do padrão.
'use strict';

function registrar(componente, mensagem, nivel = 'info') {
  const linha = `[${componente}] ${mensagem}`;
  if (nivel === 'erro') console.error(linha);
  else console.log(linha);
}

const logInfo = (componente, mensagem) => registrar(componente, mensagem, 'info');
const logErro = (componente, mensagem) => registrar(componente, mensagem, 'erro');

module.exports = { registrar, logInfo, logErro };
