#!/usr/bin/env python3
# Troca a mensagem cadastrada de TODAS as lojas no sistema de gestão
# da CardGraf pelo texto novo aprovado pela Suelen em 20/12/2026.
# - Usa o login guardado em .env-cardgraf (notebook) ou .env (VPS) (nada de senha no chat).
# - Antes de trocar, salva backup das mensagens atuais num JSON local.
# - Troca a 1ª loja, confere se só a mensagem mudou, e só então segue.
import json, sys, time, urllib.request, urllib.error
from datetime import datetime
from pathlib import Path

BASE = Path(__file__).resolve().parent
NOVA_MENSAGEM = """Olá! Tudo bem? 😊
Meu nome é Suelen, sou atendente da CARDGRAF.

Estamos entrando em contato para apresentar nossas soluções em comunicação visual e gráfica rápida.
🖨️ Confira alguns dos nossos principais produtos:
✅ Cartões de visita personalizados
✅ Panfletos e flyers
✅ Banners promocionais
✅ Adesivos personalizados
✅ Sacolas e embalagens para delivery
✅ Materiais gráficos para divulgação da sua empresa

📲 Solicite seu orçamento sem compromisso!

CARDGRAF – Sua marca merece destaque!

Atenciosamente,
Suelen | Atendimento CARDGRAF
instagram: @cardgrafsg"""

def ler_env():
    env = {}
    candidatos = [BASE / ".env-cardgraf", BASE / ".env",
                  BASE.parent / "notebook" / ".env-cardgraf",
                  BASE.parent / "vps" / ".env", BASE.parent / ".env"]
    arquivo = next((c for c in candidatos if c.exists()), candidatos[0])
    for linha in arquivo.read_text(encoding="utf-8").splitlines():
        if "=" in linha and not linha.strip().startswith("#"):
            k, v = linha.split("=", 1)
            env[k.strip()] = v.strip()
    return env

env = ler_env()
GESTAO = env.get("GESTAO_URL", "https://cardgraf-gestao-dev.cardgraf-sg.workers.dev").rstrip("/")

def req(metodo, caminho, corpo=None, cookie=None):
    dados = json.dumps(corpo).encode() if corpo is not None else None
    r = urllib.request.Request(GESTAO + caminho, data=dados, method=metodo)
    r.add_header("Content-Type", "application/json")
    r.add_header("Accept", "application/json")
    r.add_header("User-Agent", "Mozilla/5.0 (X11; Linux x86_64; rv:128.0) Gecko/20100101 Firefox/128.0")
    r.add_header("Origin", GESTAO)
    r.add_header("Referer", GESTAO + "/")
    if cookie:
        r.add_header("Cookie", cookie)
    try:
        with urllib.request.urlopen(r, timeout=30) as resp:
            return resp.status, resp.headers, json.loads(resp.read() or b"{}")
    except urllib.error.HTTPError as e:
        try:
            corpo_resp = json.loads(e.read() or b"{}")
        except Exception:
            corpo_resp = {}
        return e.code, e.headers, corpo_resp

# Login
status, headers, corpo_login = req("POST", "/api/auth/login",
                         {"usuario": env.get("GESTAO_USUARIO"), "senha": env.get("GESTAO_SENHA")})
if status != 200:
    sys.exit(f"Login no sistema de gestão falhou (HTTP {status}): {str(corpo_login)[:200]}. Nada foi trocado.")
cookie = (headers.get("Set-Cookie") or "").split(";")[0]
if not cookie:
    sys.exit("Login aceito, mas sem cookie de sessão. Nada foi trocado.")

def buscar_todas():
    lojas, pagina = [], 1
    while True:
        status, _, corpo = req("GET", f"/api/lojas?tamanho=100&pagina={pagina}", cookie=cookie)
        if status != 200:
            sys.exit(f"Busca de lojas falhou (HTTP {status}) na página {pagina}.")
        dados = corpo.get("data") or {}
        itens = dados.get("itens") or []
        lojas.extend(itens)
        if not itens or pagina >= (dados.get("paginas") or 1):
            return lojas
        pagina += 1

lojas = buscar_todas()
print(f"Lojas encontradas no sistema: {len(lojas)}")
print("A mensagem de TODAS elas será trocada por:\n")
print(NOVA_MENSAGEM)
print()
if input("Digite TROCAR para confirmar: ").strip() != "TROCAR":
    sys.exit("Cancelado, nada foi trocado.")

# Backup das mensagens atuais
backup = BASE / f"backup-mensagens-antes-{datetime.now():%Y%m%d-%H%M%S}.json"
backup.write_text(json.dumps(
    [{"id": l.get("id"), "nome": l.get("nome"), "mensagem": l.get("mensagem")} for l in lojas],
    ensure_ascii=False, indent=2), encoding="utf-8")
print(f"Backup das mensagens atuais salvo em {backup.name}")

def trocar(loja):
    status, _, _ = req("PUT", f"/api/lojas/{loja['id']}", {"mensagem": NOVA_MENSAGEM}, cookie=cookie)
    return status == 200

# Primeira loja + conferência antes de seguir
primeira = lojas[0]
if not trocar(primeira):
    sys.exit(f"Falhou já na primeira loja (id {primeira.get('id')}). Nada mais foi trocado.")
conferencia = {l["id"]: l for l in buscar_todas()}.get(primeira["id"], {})
if conferencia.get("mensagem") != NOVA_MENSAGEM or conferencia.get("nome") != primeira.get("nome") \
        or conferencia.get("status") != primeira.get("status"):
    sys.exit("A conferência da primeira loja não bateu (mensagem/nome/status). "
             "Parei antes de trocar as demais; avise a Manga com este aviso.")
print(f"Primeira loja conferida: {primeira.get('nome')} — só a mensagem mudou. Seguindo...")

ok, falhas = 1, []
for i, loja in enumerate(lojas[1:], start=2):
    if trocar(loja):
        ok += 1
    else:
        falhas.append(loja.get("id"))
    if i % 50 == 0:
        print(f"  {i}/{len(lojas)}...")
    time.sleep(0.05)

depois = buscar_todas()
com_nova = sum(1 for l in depois if l.get("mensagem") == NOVA_MENSAGEM)
print(f"\nPronto: {ok} lojas atualizadas, {len(falhas)} falhas {falhas if falhas else ''}.")
print(f"Conferência final: {com_nova} de {len(depois)} lojas estão com a mensagem nova.")
