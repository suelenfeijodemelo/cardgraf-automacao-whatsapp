// CardGraf SG — arquivo do anexo em volume, metadados no banco.
//
// Desde a migration 003 o conteúdo do anexo (imagem/PDF) mora em
// arquivo no volume de dados (<dados>/anexos/<id>.<ext>, permissão
// 600), e o PostgreSQL guarda só metadados (nome, tipo, tamanho,
// caminho e sha256). Anexo antigo com base64 no banco é migrado para
// arquivo na subida, de forma idempotente (ver repositorio-banco.js);
// a leitura continua entregando base64 para quem envia (WAHA/workflow),
// então nada muda para os serviços.
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const EXTENSOES = {
  'image/jpeg': 'jpg', 'image/png': 'png',
  'image/webp': 'webp', 'application/pdf': 'pdf',
};

// Id de anexo é gerado pelo painel (anexo-<hex>); qualquer outra coisa
// é recusada aqui para nunca virar caminho fora da pasta de anexos.
function idSeguro(id) {
  return /^[a-z0-9][a-z0-9-]{2,80}$/i.test(String(id || ''));
}

function criarArmazenamentoAnexos(diretorioDados) {
  const pasta = path.join(diretorioDados, 'anexos');

  function caminhoRelativo(id, tipoMime) {
    return `anexos/${id}.${EXTENSOES[tipoMime] || 'bin'}`;
  }
  function caminhoAbsoluto(relativo) {
    const resolvido = path.resolve(diretorioDados, String(relativo || ''));
    if (!resolvido.startsWith(path.resolve(pasta) + path.sep)) return null;
    return resolvido;
  }

  // Grava o arquivo (escrita atômica: temporário + rename, 600) e
  // devolve { arquivo, sha256 }. Rodar de novo com o mesmo conteúdo
  // só regrava igual — idempotente.
  function gravar(anexo) {
    if (!idSeguro(anexo.id)) {
      throw new Error(`id de anexo inválido: ${anexo.id}`);
    }
    const bytes = Buffer.from(String(anexo.base64 || ''), 'base64');
    if (!bytes.length) throw new Error('anexo sem conteúdo para gravar');
    fs.mkdirSync(pasta, { recursive: true, mode: 0o700 });
    const relativo = caminhoRelativo(anexo.id, anexo.tipoMime);
    const destino = caminhoAbsoluto(relativo);
    const temporario = `${destino}.tmp-${process.pid}`;
    fs.writeFileSync(temporario, bytes, { mode: 0o600 });
    fs.renameSync(temporario, destino);
    return {
      arquivo: relativo,
      sha256: crypto.createHash('sha256').update(bytes).digest('hex'),
    };
  }

  // Lê o arquivo e devolve base64 (formato que WAHA/workflow usam),
  // ou null se o arquivo sumiu do volume.
  function lerBase64(relativo) {
    const absoluto = caminhoAbsoluto(relativo);
    if (!absoluto) return null;
    try {
      return fs.readFileSync(absoluto).toString('base64');
    } catch {
      return null;
    }
  }

  function remover(relativo) {
    const absoluto = caminhoAbsoluto(relativo);
    if (!absoluto) return;
    try { fs.unlinkSync(absoluto); } catch { /* já não existe */ }
  }

  return { pasta, gravar, lerBase64, remover, caminhoRelativo };
}

module.exports = { criarArmazenamentoAnexos, idSeguro };
