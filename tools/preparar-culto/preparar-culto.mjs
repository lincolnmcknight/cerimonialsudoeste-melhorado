// Preparar culto: busca a programação publicada no site Cerimonial Sudoeste e
// monta um arquivo .llja (liturgia do LouvorJA clássico) com:
//   - os hinos e músicas, na ordem, já ligados ao banco do LouvorJA;
//   - o vídeo do Informativo Mundial (baixado do blog do Daniel Locutor, em
//     português Full HD; se não der, procurado na pasta Downloads);
//   - o item do Provai e Vede apontando para os Itens Agendados;
//   - os demais itens do culto como arquivo/diretório vazio, para o operador
//     acompanhar e, se precisar, escolher um arquivo.
// Grava direto na liturgia do dia da semana da programação (com backup).
// Com --avulsa, gera um .llja e abre no LouvorJA, que importa na guia Avulsa.
//
// Uso:  node preparar-culto.mjs [--id <uuid>] [--auto] [--avulsa] [--nao-abrir]
//                               [--arquivo-liturgia <liturgia.ja de teste>]
// Só altera a liturgia.ja do LouvorJA (o dia do culto), sempre com backup.

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import zlib from 'node:zlib';
import readline from 'node:readline/promises';
import { execFileSync, spawn } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';

const PASTA = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);

// Aberto pelo botão do site: louvorja-culto://preparar/<uuid>. Qualquer página
// pode chamar esse link, então dele só se aproveita um UUID válido, e a
// gravação sempre pede confirmação (as outras opções são ignoradas).
const LINK = args.find((a) => /^louvorja-culto:/i.test(a));
const VIA_LINK = Boolean(LINK);
const ID_DO_LINK = LINK ? (LINK.match(/^louvorja-culto:\/*preparar\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/?$/i)?.[1] ?? '') : null;
const opt = (n) => !VIA_LINK && args.includes(n);
const optVal = (n) => { if (VIA_LINK) return undefined; const i = args.indexOf(n); return i >= 0 ? args[i + 1] : undefined; };

const avisos = [];
const avisa = (m) => { avisos.push(m); };

// ---------------------------------------------------------------- utilidades

// A Área de Trabalho pode estar no OneDrive: pergunta ao Windows onde ela fica.
let _desktop;
function pastaDesktop() {
  if (_desktop === undefined) {
    try {
      _desktop = execFileSync('powershell.exe', ['-NoProfile', '-Command',
        '[Console]::OutputEncoding=[Text.Encoding]::UTF8; [Environment]::GetFolderPath("Desktop")'], { encoding: 'utf8' }).trim();
    } catch { _desktop = path.join(os.homedir(), 'Desktop'); }
  }
  return _desktop;
}
const expande = (p) => p.replace(/%([^%]+)%/g, (_, v) => (v.toUpperCase() === 'DESKTOP' ? pastaDesktop() : process.env[v] ?? ''));

function lerConfig() {
  let t = fs.readFileSync(path.join(PASTA, 'config.json'), 'utf8');
  if (t.charCodeAt(0) === 0xfeff) t = t.slice(1);
  return JSON.parse(t);
}

// minúsculas, sem acento, sem pontuação, espaços simples
const norm = (s) => String(s ?? '')
  .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

// nome da música no banco sem o "(Hino nº 032)" do fim
const nomeLimpo = (s) => String(s ?? '').replace(/\(\s*hino\s*n[ºo°.]*\s*\d+\s*\)\s*$/i, '').trim();

function parecidos(a, b) {
  const x = norm(a), y = norm(b);
  if (!x || !y) return false;
  if (x === y || x.includes(y) || y.includes(x)) return true;
  const tx = new Set(x.split(' ').filter((w) => w.length > 2));
  const ty = y.split(' ').filter((w) => w.length > 2);
  if (!tx.size || !ty.length) return false;
  const comuns = ty.filter((w) => tx.has(w)).length;
  return comuns / Math.max(tx.size, ty.length) >= 0.5;
}

const hoje = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const dataBR = (iso) => iso.split('-').reverse().join('/');

// ------------------------------------------------------------------ Supabase

async function supa(cfg, caminho) {
  const r = await fetch(`${cfg.supabaseUrl}/rest/v1/${caminho}`, {
    headers: { apikey: cfg.supabaseChavePublica, Authorization: `Bearer ${cfg.supabaseChavePublica}` },
  });
  if (!r.ok) throw new Error(`Site respondeu ${r.status}: ${await r.text()}`);
  return r.json();
}

async function escolherProgramacao(cfg, rl) {
  if (VIA_LINK && !ID_DO_LINK) throw new Error('Link do site inválido.');
  const id = ID_DO_LINK || optVal('--id');
  if (id) {
    if (!/^[0-9a-f-]{36}$/i.test(id)) throw new Error('Código de programação inválido: ' + id);
    const [p] = await supa(cfg, `programacoes?select=id,titulo,data,horario_inicio,tipo&id=eq.${encodeURIComponent(id)}`);
    if (!p) throw new Error('Programação não encontrada (ou não publicada): ' + id);
    return p;
  }
  const lista = await supa(cfg,
    `programacoes?select=id,titulo,data,horario_inicio,tipo&status=eq.publicado&data=gte.${hoje()}&order=data.asc,horario_inicio.asc&limit=6`);
  if (!lista.length) throw new Error('Nenhuma programação publicada de hoje em diante no site.');
  if (lista.length === 1 || opt('--auto')) return lista[0];

  console.log('\nProgramações publicadas:');
  lista.forEach((p, i) => console.log(`  ${i + 1}) ${dataBR(p.data)} ${String(p.horario_inicio ?? '').slice(0, 5)}  ${p.titulo}`));
  const r = (await rl.question('\nQual montar? [1] ')).trim();
  const n = r === '' ? 1 : parseInt(r, 10);
  if (!(n >= 1 && n <= lista.length)) throw new Error('Opção inválida.');
  return lista[n - 1];
}

// ------------------------------------------------------- banco do LouvorJA

function abrirBanco(cfg) {
  const arq = expande(cfg.bancoLouvorJA);
  if (!fs.existsSync(arq)) throw new Error('Banco do LouvorJA não encontrado em ' + arq);
  return new DatabaseSync(arq, { readOnly: true });
}

function carregarMusicas(db) {
  const linhas = db.prepare(
    `select ID, NOME, NOME_ALBUM_COM, FAIXA, TIPO_HASD, TIPO_JA from LISTA_MUSICAS`).all();
  const porId = new Map();
  for (const l of linhas) {
    const m = porId.get(l.ID) ?? {
      id: l.ID, nome: nomeLimpo(l.NOME), nomeN: norm(nomeLimpo(l.NOME)),
      hasd: false, antigo: false, ja: false, faixaHino: null, faixaAntigo: null, albuns: [],
    };
    m.albuns.push(l.NOME_ALBUM_COM);
    if (l.TIPO_HASD === 'S') { m.hasd = true; m.faixaHino = l.FAIXA; }
    if (/hin[aá]rio adventista 1996/i.test(l.NOME_ALBUM_COM)) { m.antigo = true; m.faixaAntigo = l.FAIXA; }
    if (l.TIPO_JA === 'S') m.ja = true;
    porId.set(l.ID, m);
  }
  const hinos = new Map(), antigos = new Map();
  for (const h of db.prepare('select ID, FAIXA from HINARIO_ADVENTISTA').all()) hinos.set(h.FAIXA, porId.get(h.ID));
  for (const h of db.prepare('select ID, FAIXA from HINARIO_ADVENTISTA_1996').all()) antigos.set(h.FAIXA, porId.get(h.ID));
  return { todas: [...porId.values()], hinos, antigos };
}

// Lê o campo "mídia" da programação. Exemplos reais:
//   "Porque Ele Vive (471)", "Inteiramente Fiel | 311", "Digno | Adoradores 5",
//   "Nos braços de Jesus (CD Jovem 1996)", "Falar com Deus (REFRÃO)",
//   "Porque Ele Vive (471) pasta", "Ó Deus de Amor (HA 1)", "Hino 32 hinário antigo"
function lerCampoMidia(txt) {
  let s = String(txt ?? '').trim();
  // "pasta": letra modificada, em arquivo .slja na pasta Letras Modificadas
  let pasta = false;
  s = s.replace(/[\s,;|–-]*\(?\s*\bpasta\b\s*\)?/gi, () => { pasta = true; return ' '; }).trim();
  // hinário antigo: "HA", "hinário antigo", "hino antigo", "antigo hinário", "1996" junto de hino/hinário
  let antigo = false;
  const marcaAntigo = [
    /\(?\s*\b(antigo\s+hin[aá]rio|hin[aá]rio\s+antigo|hino\s+antigo)\b(\s+1996)?\s*\)?/gi,
    /\(?\s*\bhin[aá]rio(\s+adventista)?\s+1996\b\s*\)?/gi,
    /\bHA\b(\s*1996)?/g, // só em maiúsculas, para não confundir com "há"
  ];
  for (const re of marcaAntigo) s = s.replace(re, (x) => { antigo = true; return /\d{1,3}\s*$/.test(x) ? x.replace(/^.*?(\d{1,3})\s*$/, ' $1') : ' '; });
  s = s.replace(/\(\s*\)/g, ' ').replace(/\s*[|–-]\s*$/, '').replace(/\s{2,}/g, ' ').trim();

  let nome = s, numero = null, dica = '';
  let m;
  if ((m = nome.match(/^\s*(?:hino\s*)?(?:n[ºo°.]*\s*)?(\d{1,3})\s*$/i))) { numero = parseInt(m[1], 10); nome = ''; }
  else if ((m = nome.match(/^(.*?)\s*[(|]\s*(?:hino\s*)?(?:n[ºo°.]*\s*)?\b(\d{1,3})\s*\)?\s*$/i))) { nome = m[1].trim(); numero = parseInt(m[2], 10); }
  else if ((m = nome.match(/^(.*?)\s+(?:hino\s*)?n[ºo°.]+\s*(\d{1,3})\s*$/i))) { nome = m[1].trim(); numero = parseInt(m[2], 10); }
  else if ((m = nome.match(/^(?:hino\s*)?(?:n[ºo°.]*\s*)?(\d{1,3})\b\s*[-–|:]?\s*(.*)$/i)) && (/^\s*hino/i.test(nome) || /^\s*\d{1,3}\s*[-–|:]/.test(nome))) {
    numero = parseInt(m[1], 10); nome = m[2].trim();
  }
  nome = nome.replace(/^hino\s+/i, '').replace(/[\s|–-]+$/, '').trim();
  if (numero === null) {
    m = nome.match(/^(.*?)\s*(?:\(([^)]*)\)|\|\s*(.+))\s*$/);
    if (m && m[1].trim()) { nome = m[1].trim(); dica = (m[2] ?? m[3] ?? '').trim(); }
  }
  return { nome, numero, dica, antigo, pasta };
}

function pontuaAlbum(musica, dica) {
  const d = norm(dica);
  if (!d) return 0;
  let p = 0;
  for (const a of musica.albuns) if (parecidos(a, dica)) p = Math.max(p, 3);
  if (/\b(cd )?(jovem|ja)\b/.test(d) && musica.ja) p = Math.max(p, 2);
  const ano = d.match(/\b(19|20)\d\d\b/);
  if (ano && musica.albuns.some((a) => a.includes(ano[0]))) p += 1;
  return p;
}

// Ordem de preferência quando só vem o nome:
//   hinário novo (2022) > coletâneas de músicas > (hinário antigo só se pedido)
// Com "hinário antigo" pedido: hinário antigo > hinário novo > coletâneas.
function buscaPorNome(base, nome, dicas, antigo) {
  const n = norm(nome);
  if (!n) return null;
  const permitida = (m) => antigo || !m.antigo || m.hasd;
  const grupo = (m) => antigo ? (m.antigo ? 0 : m.hasd ? 1 : 2) : (m.hasd ? 0 : 1);
  let cands = base.todas.filter((m) => permitida(m) && m.nomeN === n);
  if (!cands.length) cands = base.todas.filter((m) => permitida(m) && (m.nomeN.startsWith(n) || (n.length >= 8 && m.nomeN.includes(n))));
  if (!cands.length) return null;
  // Dica forte (coletânea com o mesmo nome da dica ou da atividade, como
  // "Oração Intercessora") vale mais que a preferência pelo hinário.
  const fortes = cands.filter((m) => dicas.some((d) => pontuaAlbum(m, d) >= 3));
  if (fortes.length === 1) return { musica: fortes[0], certeza: true };
  const melhorGrupo = Math.min(...cands.map(grupo));
  cands = cands.filter((m) => grupo(m) === melhorGrupo);
  if (cands.length === 1) return { musica: cands[0], certeza: true };
  const pont = cands.map((m) => ({ m, p: Math.max(0, ...dicas.map((d) => pontuaAlbum(m, d))) }));
  pont.sort((a, b) => b.p - a.p);
  const certeza = pont[0].p > 0 && pont[0].p > pont[1].p;
  return { musica: pont[0].m, certeza, outras: pont.length - 1 };
}

function acharMusica(base, midia, atividade) {
  const { nome, numero, dica, antigo } = lerCampoMidia(midia);
  const dicas = [dica, atividade].filter(Boolean);
  const livro = antigo ? base.antigos : base.hinos;
  const qual = antigo ? 'hino antigo' : 'hino';
  if (numero !== null) {
    const hino = livro.get(numero);
    if (hino && (!nome || parecidos(hino.nome, nome))) return { musica: hino };
    if (nome) {
      // número e nome não batem: vale o nome
      const porNome = buscaPorNome(base, nome, dicas, antigo);
      if (porNome) {
        return { musica: porNome.musica, aviso: `"${midia}": o ${qual} ${numero} é "${hino?.nome ?? '?'}", então usei "${porNome.musica.nome}" pelo nome. Confira.` };
      }
    }
    if (hino) return { musica: hino, aviso: `"${midia}": não achei "${nome}" pelo nome. Usei o ${qual} ${numero}, "${hino.nome}". Confira.` };
  }
  const r = buscaPorNome(base, nome, dicas, antigo);
  if (!r) return null;
  if (!r.certeza) return { musica: r.musica, aviso: `"${midia}": há ${r.outras + 1} músicas com esse nome. Escolhi "${r.musica.nome}" (${r.musica.albuns[0]}). Confira.` };
  return { musica: r.musica };
}

// ---------------------------------------------------- Letras Modificadas

function listarLetrasModificadas(cfg) {
  const pasta = expande(cfg.pastaLetrasModificadas ?? '%DESKTOP%\\Letras Modificadas');
  const arquivos = [];
  const varre = (d) => {
    let itens = [];
    try { itens = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of itens) {
      const c = path.join(d, e.name);
      if (e.isDirectory()) varre(c);
      else if (/\.slja$/i.test(e.name)) arquivos.push({ c, n: norm(e.name.replace(/\.slja$/i, '')) });
    }
  };
  varre(pasta);
  return { pasta, arquivos, existe: fs.existsSync(pasta) };
}

function acharLetraModificada(letras, nome, numero) {
  const n = norm(nome);
  const num = numero !== null ? String(numero) : null;
  const semNumero = (s) => s.replace(/\b0*\d{1,3}\b/g, ' ').replace(/\s+/g, ' ').trim();
  return letras.arquivos.find((a) => n && semNumero(a.n) === n)
    ?? letras.arquivos.find((a) => n && (semNumero(a.n).includes(n) || (semNumero(a.n).length >= 6 && n.includes(semNumero(a.n)))))
    ?? (num ? letras.arquivos.find((a) => new RegExp(`(^|\\s)0*${num}(\\s|$)`).test(a.n)) : undefined)
    ?? null;
}

// ---------------------------------------------------- Informativo Mundial

const MESES = ['JANEIRO', 'FEVEREIRO', 'MARCO', 'ABRIL', 'MAIO', 'JUNHO', 'JULHO', 'AGOSTO', 'SETEMBRO', 'OUTUBRO', 'NOVEMBRO', 'DEZEMBRO'];
const desescapaHtml = (s) => s.replace(/&#0*38;|&amp;/g, '&').replace(/&#0*124;/g, '|').replace(/&quot;/g, '"').replace(/&#8211;/g, '–');

async function buscarTexto(url) {
  const r = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 (preparar-culto)' } });
  if (!r.ok) throw new Error(`${url} respondeu ${r.status}`);
  return r.text();
}

// Baixa do blog do Daniel Locutor o zip "Vídeo em Português 1920x1080p" do
// informativo da data do culto. Devolve o caminho do zip, ou null.
async function baixarInformativo(cfg, dataCulto) {
  const inf = cfg.informativo ?? {};
  const feed = inf.feed ?? 'https://www.daniellocutor.com.br/cat/informativo-mundial-das-missoes/feed/';
  const pasta = expande(inf.pastaInformativos ?? '%USERPROFILE%\\LouvorJA-Culto\\informativos');
  const [a, m, d] = dataCulto.split('-');
  const nomeZip = `informativo_${d}${m}${a.slice(2)}_alta.zip`;
  const destino = path.join(pasta, nomeZip);
  if (fs.existsSync(destino) && fs.statSync(destino).size > 1e6) return { zip: destino, origem: `${nomeZip} (já baixado antes)` };

  // 1) o post da semana, pela data no título
  const xml = await buscarTexto(feed);
  const posts = [...xml.matchAll(/<item>[\s\S]*?<title>([\s\S]*?)<\/title>[\s\S]*?<link>([\s\S]*?)<\/link>/g)]
    .map((x) => ({ titulo: norm(desescapaHtml(x[1])), link: x[2].trim() }));
  const alvo1 = norm(`${parseInt(d, 10)} ${MESES[parseInt(m, 10) - 1]} ${a}`);
  const alvo2 = norm(`${d} ${MESES[parseInt(m, 10) - 1]} ${a}`);
  const post = posts.find((p) => p.titulo.includes(alvo2) || p.titulo.includes(alvo1));
  if (!post) return null;

  // 2) o link do vídeo em português Full HD
  const html = await buscarTexto(post.link);
  const links = [...html.matchAll(/<a\s[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi)]
    .map((x) => ({ href: desescapaHtml(x[1]), texto: norm(x[2].replace(/<[^>]+>/g, ' ')) }));
  const link = links.find((l) => /portugues/.test(l.texto) && /1920|1080|full ?hd|alta/.test(l.texto))
    ?? links.find((l) => /video em portugues/.test(l.texto));
  if (!link) { avisa(`Achei o post do Informativo, mas não o link do vídeo em português: ${post.link}`); return null; }

  // 3) download (o link redireciona para o servidor de arquivos da igreja)
  console.log('Baixando o Informativo do site do Daniel Locutor...');
  const r = await fetch(new URL(link.href, post.link), { headers: { 'User-Agent': 'Mozilla/5.0 (preparar-culto)' }, redirect: 'follow' });
  if (!r.ok || !r.body) throw new Error(`Download do Informativo falhou (${r.status}).`);
  fs.mkdirSync(pasta, { recursive: true });
  const nomeReal = decodeURIComponent(path.basename(new URL(r.url).pathname)) || nomeZip;
  const final = /\.zip$/i.test(nomeReal) ? path.join(pasta, nomeZip) : path.join(pasta, nomeReal);
  const parcial = final + '.baixando';
  const { Readable } = await import('node:stream');
  const { pipeline } = await import('node:stream/promises');
  await pipeline(Readable.fromWeb(r.body), fs.createWriteStream(parcial));
  fs.renameSync(parcial, final);
  return { zip: final, origem: `${path.basename(final)} (baixado agora, ${(fs.statSync(final).size / 1048576).toFixed(1)} MB)` };
}

function extrairVideo(arquivo, pastaTrabalho) {
  if (!/\.zip$/i.test(arquivo)) return arquivo;
  const destino = path.join(pastaTrabalho, 'informativo_extraido');
  fs.rmSync(destino, { recursive: true, force: true });
  fs.mkdirSync(destino, { recursive: true });
  execFileSync('tar', ['-xf', arquivo, '-C', destino], { stdio: 'ignore' });
  const videos = [];
  const varre = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const c = path.join(d, e.name);
      if (e.isDirectory()) varre(c);
      else if (/\.(mp4|mov|mkv)$/i.test(e.name) && !e.name.startsWith('._')) videos.push({ c, s: fs.statSync(c).size });
    }
  };
  varre(destino);
  if (!videos.length) return null;
  videos.sort((a, b) => b.s - a.s); // o maior costuma ser o Full HD
  return videos[0].c;
}

async function obterInformativo(cfg, dataCulto, pastaTrabalho) {
  try {
    const b = await baixarInformativo(cfg, dataCulto);
    if (b) {
      const video = extrairVideo(b.zip, pastaTrabalho);
      if (video) return { video, origem: `${b.origem} → ${path.basename(video)}` };
      avisa(`O arquivo ${path.basename(b.zip)} não tem vídeo dentro.`);
    } else {
      avisa(`O Informativo de ${dataBR(dataCulto)} ainda não está no site do Daniel Locutor. Procurei na pasta Downloads.`);
    }
  } catch (e) {
    avisa(`Não consegui baixar o Informativo do site (${e.message}). Procurei na pasta Downloads.`);
  }
  return acharInformativo(cfg, pastaTrabalho);
}

function acharInformativo(cfg, pastaTrabalho) {
  const pasta = expande(cfg.pastaDownloads);
  const palavra = norm(cfg.informativo?.palavraNoNomeDoArquivo ?? 'informativo');
  const limite = Date.now() - (cfg.informativo?.diasParaTras ?? 14) * 86400000;
  let arquivos = [];
  try { arquivos = fs.readdirSync(pasta); } catch { return null; }
  const cands = arquivos
    .filter((n) => norm(n).includes(palavra) && /\.(zip|mp4|mov|mkv)$/i.test(n))
    .map((n) => ({ n, c: path.join(pasta, n), t: fs.statSync(path.join(pasta, n)).mtimeMs }))
    .filter((x) => x.t >= limite)
    .sort((a, b) => b.t - a.t);
  if (!cands.length) return null;
  const esc = cands[0];
  const video = extrairVideo(esc.c, pastaTrabalho);
  if (!video) { avisa(`O arquivo ${esc.n} não tem vídeo dentro.`); return null; }
  return { video, origem: video === esc.c ? `Downloads: ${esc.n}` : `Downloads: ${esc.n} → ${path.basename(video)}` };
}

// ------------------------------------------------------- Provai e Vede

// O XML do ClientDataSet vem em ANSI (Windows-1252).
const lerXmlAnsi = (arq) => new TextDecoder('windows-1252').decode(fs.readFileSync(arq));
const atributos = (linha) => {
  const o = {};
  for (const m of linha.matchAll(/(\w+)="([^"]*)"/g)) o[m[1]] = m[2].replace(/&#092;/g, '\\').replace(/&amp;/g, '&').replace(/&quot;/g, '"');
  return o;
};

function acharProvai(cfg, dataCulto) {
  const pasta = expande(cfg.pastaDadosLouvorJA);
  const arqCat = path.join(pasta, 'itensAgendadosCategorias.xml');
  const arqIt = path.join(pasta, 'itensAgendados.xml');
  if (!fs.existsSync(arqCat)) { avisa('Não achei os Itens Agendados do LouvorJA.'); return null; }
  const palavra = norm(cfg.provaiEVede?.palavraNaCategoria ?? 'provai');
  const cats = [...lerXmlAnsi(arqCat).matchAll(/<ROW [^>]*\/>/g)].map((m) => atributos(m[0]))
    .filter((c) => norm(c.NOME).includes(palavra));
  if (!cats.length) { avisa('Não há categoria "Provai e Vede" nos Itens Agendados do LouvorJA.'); return null; }
  const ano = dataCulto.slice(0, 4);
  const doAno = cats.find((c) => c.NOME.includes(ano));
  const cat = doAno ?? cats[cats.length - 1];
  if (!doAno) avisa(`Não há categoria do Provai e Vede de ${ano} nos Itens Agendados. Usei "${cat.NOME}", mas ela não deve ter o vídeo deste sábado.`);

  const itens = fs.existsSync(arqIt) ? [...lerXmlAnsi(arqIt).matchAll(/<ROW [^>]*\/>/g)].map((m) => atributos(m[0])) : [];
  const doDia = itens.find((i) => i.CATEGORIA === cat.ID && i.DATA === dataCulto.replace(/-/g, ''));
  if (!doDia) avisa(`Não há vídeo do Provai e Vede agendado para ${dataBR(dataCulto)} em "${cat.NOME}".`);
  else if (doDia.ARQUIVO && !fs.existsSync(doDia.ARQUIVO)) avisa(`O vídeo agendado do Provai e Vede não existe mais no PC: ${doDia.ARQUIVO}`);
  return { cat, doDia };
}

// --------------------------------------------------------- montar a liturgia

const COR_MUSICA = '#FF6600';
const COR_PADRAO = '#00004F';
const COR_VIDEO = '#008000';
const NOMES_DIAS = ['Domingo', 'Segunda-feira', 'Terça-feira', 'Quarta-feira', 'Quinta-feira', 'Sexta-feira', 'Sábado'];

// modo 'dia': arquivos com caminho completo no PC. modo 'avulsa': arquivos
// vão dentro do .llja (lista em pacote).
function montarItens(prog, itensSite, base, informativo, provai, letras, modo) {
  const saida = [];
  const pacote = [];
  const usados = new Set();
  let seq = 0;
  const carimbo = new Date().toISOString().replace(/\D/g, '').slice(0, 14);
  const novoId = () => `item_${carimbo}_${String(++seq).padStart(2, '0')}`;
  const ehMusical = (a) => /hino|louvor|m[uú]sica|ofert|prel[uú]dio|despedida|infantil|intercess|abertura|encerramento|po[sś]l[uú]dio|corinho/i.test(a);
  const naoEhMusica = (m) => /^(v[ií]deo|slide|timer|cron[oô]metro)\b/i.test(m) || /\b\d{1,3}\s*:\s*\d/.test(m) ||
    /^(\d\s*[ªaº]?\s*)?[A-ZÁÉÍÓÚ][a-záéíóúãõç]+\.?\s+\d+(\s*[:.,]\s*\d+)?/.test(m) && !/[(|]/.test(m);
  const itemArquivo = (titulo, caminho, cor) => {
    if (modo === 'dia') {
      return { id: novoId(), tipo: 'arquivo', item: titulo, cor, subtipo: 'arq', subitem: 'Arquivo ' + caminho, dir: caminho, dir_info: 'E' };
    }
    let nome = path.basename(caminho).replace(/[^\x20-\x7E]/g, '_');
    const ext = path.extname(nome); const raiz = nome.slice(0, nome.length - ext.length);
    for (let n = 2; usados.has(nome.toLowerCase()); n++) nome = `${raiz} (${n})${ext}`;
    usados.add(nome.toLowerCase());
    pacote.push({ nome: 'arquivos/' + nome, arquivo: caminho });
    return { id: novoId(), tipo: 'arquivo', item: titulo, cor, subtipo: 'arq', subitem: 'Arquivo ' + nome, dir: 'arquivos/' + nome, dir_info: 'L' };
  };
  const itemMusica = (titulo, m) => ({
    id: novoId(), tipo: 'musica', item: titulo, cor: COR_MUSICA, escolha: false, musica: m.id,
    subtipo: m.hasd ? 'hasd' : m.ja ? 'ja' : 'div',
    subitem: m.hasd ? `Hino nº ${String(m.faixaHino).padStart(3, '0')} - ${m.nome} (Hinário Adventista)`
      : m.antigo ? `Música ${m.nome} (Hinário Adventista 1996)` : `Música ${m.nome} (${m.albuns[0]})`,
  });

  for (const it of itensSite) {
    const atividade = (it.atividade ?? '').trim() || 'Item';
    const midia = (it.midia ?? '').trim();
    const titulo = atividade;

    if (/informativo/i.test(atividade)) {
      if (informativo) saida.push(itemArquivo(titulo, informativo.video, COR_VIDEO));
      else saida.push({ id: novoId(), tipo: 'arquivo', item: titulo, cor: COR_VIDEO, subtipo: 'arq', subitem: 'Arquivo', dir: '', dir_info: 'E' });
      continue;
    }
    if (/provai\s*e\s*vede/i.test(atividade)) {
      const o = { id: novoId(), tipo: 'itens-agendados', item: provai ? provai.cat.NOME : titulo, cor: COR_VIDEO, subitem: '' };
      if (provai) o.id_categoria = provai.cat.ID;
      saida.push(o);
      continue;
    }
    if (midia && !naoEhMusica(midia)) {
      const campo = lerCampoMidia(midia);
      if (campo.pasta) {
        const arq = acharLetraModificada(letras, campo.nome, campo.numero);
        if (arq) { saida.push(itemArquivo(titulo, arq.c, COR_MUSICA)); continue; }
        avisa(letras.existe
          ? `"${midia}": não achei o .slja de "${campo.nome}" em ${letras.pasta}. Usei a música normal do LouvorJA.`
          : `"${midia}": a pasta ${letras.pasta} não existe neste PC. Usei a música normal do LouvorJA.`);
      }
      const achou = acharMusica(base, midia, atividade);
      if (achou && (ehMusical(atividade) || !achou.aviso)) {
        if (achou.aviso) avisa(achou.aviso);
        saida.push(itemMusica(titulo, achou.musica));
        continue;
      }
      if (ehMusical(atividade)) {
        avisa(`"${midia}" (${atividade}): não achei no LouvorJA. Ficou "a escolher".`);
        saida.push({ id: novoId(), tipo: 'musica', item: `${titulo}: ${midia}`, cor: COR_MUSICA, escolha: true, musica: -1,
          subtipo: 'escolha', subitem: 'Clique para escolher a música' });
        continue;
      }
    }
    if (!midia && !cfgGlobal.incluirItensSemMidia) continue;
    // Nada para carregar: arquivo/diretório vazio, como o LouvorJA grava. O texto
    // da mídia vai no nome, porque esse tipo não tem campo de anotação.
    saida.push({ id: novoId(), tipo: 'arquivo', item: midia ? `${titulo} (${midia})` : titulo, cor: COR_PADRAO,
      subtipo: 'arq', subitem: 'Arquivo', dir: '', dir_info: '' });
  }
  return { itens: saida, pacote };
}

// ------------------------------------------- gravar no dia (liturgia.ja)

// Cor do JSON (#RRGGBB) para a notação do Delphi no INI ($00BBGGRR).
const corIni = (hex) => {
  const h = String(hex).replace('#', '').padStart(6, '0');
  return '$00' + (h.slice(4, 6) + h.slice(2, 4) + h.slice(0, 2)).toUpperCase();
};
const valorIni = (v) => String(v ?? '').replace(/[\r\n]+/g, ' ');

function itemParaIni(it) {
  const tipo = { 'itens-agendados': 'itensagendados', bloco: 'categoria' }[it.tipo] ?? it.tipo;
  const l = [`[${it.id}]`, `tipo=${tipo}`, `item=${valorIni(it.item)}`, `cor=${corIni(it.cor ?? COR_PADRAO)}`];
  if (tipo === 'musica') {
    l.push(`escolha=${it.escolha ? 1 : 0}`, `musica=${it.musica}`, `subtipo=${it.subtipo}`, `subitem=${valorIni(it.subitem)}`);
  } else if (tipo === 'arquivo') {
    l.push(`subtipo=${it.subtipo ?? 'arq'}`, `subitem=${valorIni(it.subitem)}`, `dir=${valorIni(it.dir)}`, `dir_info=${it.dir_info ?? 'E'}`);
  } else if (tipo === 'itensagendados') {
    l.push(`subitem=${valorIni(it.subitem)}`);
    if (it.id_categoria) l.push(`id=${it.id_categoria}`);
  } else {
    l.push(`subitem=${valorIni(it.subitem)}`);
  }
  l.push('checked=');
  return l;
}

function lerIni(texto) {
  const secoes = [];
  let atual = { nome: null, linhas: [] };
  secoes.push(atual);
  for (const linha of texto.split(/\r?\n/)) {
    const m = linha.match(/^\s*\[([^\]]+)\]\s*$/);
    if (m) { atual = { nome: m[1], linhas: [] }; secoes.push(atual); }
    else atual.linhas.push(linha);
  }
  return secoes;
}

// Troca os itens de UM dia (1 = domingo ... 7 = sábado) no liturgia.ja, como o
// próprio LouvorJA faz ao aplicar uma liturgia: apaga as seções que só aquele
// dia usava, grava as novas e atualiza a ordem no [Geral]. Faz backup antes.
function gravarNoDia(cfg, arqLiturgia, dia, itens) {
  const pasta = path.dirname(arqLiturgia);
  if (fs.existsSync(path.join(pasta, 'liturgia.json'))) {
    throw new Error('Este LouvorJA guarda a liturgia em liturgia.json, formato que o script ainda não grava. Use --avulsa.');
  }
  if (!fs.existsSync(arqLiturgia)) throw new Error('Não achei a liturgia do LouvorJA em ' + arqLiturgia);

  const bruto = fs.readFileSync(arqLiturgia);
  const pastaBackup = expande(cfg.pastaBackups ?? '%USERPROFILE%\\LouvorJA-Culto\\backups');
  fs.mkdirSync(pastaBackup, { recursive: true });
  const carimbo = new Date().toISOString().replace(/\D/g, '').slice(0, 14);
  const backup = path.join(pastaBackup, `liturgia-${carimbo}.ja`);
  fs.writeFileSync(backup, bruto);

  let texto = bruto.toString('utf8');
  if (texto.charCodeAt(0) === 0xfeff) texto = texto.slice(1);
  const secoes = lerIni(texto);
  let geral = secoes.find((s) => s.nome && s.nome.toLowerCase() === 'geral');
  if (!geral) { geral = { nome: 'Geral', linhas: [] }; secoes.splice(1, 0, geral); }

  const lista = (n) => {
    const l = geral.linhas.find((x) => x.startsWith(`${n}=`));
    return l ? l.slice(String(n).length + 1).split(';').map((s) => s.trim()).filter(Boolean) : [];
  };
  const antigos = lista(dia);
  const outros = new Set();
  for (let n = 1; n <= 8; n++) if (n !== dia) lista(n).forEach((id) => outros.add(id.toLowerCase()));
  const apagar = new Set(antigos.filter((id) => !outros.has(id.toLowerCase())).map((id) => id.toLowerCase()));
  const novos = new Set(itens.map((i) => i.id.toLowerCase()));

  const agora = new Date();
  const p2 = (n) => String(n).padStart(2, '0');
  const alteraOrdem = `${p2(agora.getDate())}/${p2(agora.getMonth() + 1)}/${agora.getFullYear()} ${p2(agora.getHours())}:${p2(agora.getMinutes())}:${p2(agora.getSeconds())}`;
  const linhaDia = `${dia}=${itens.map((i) => i.id).join(';')};`;
  const linhaOrdem = `AlteraOrdem-${dia}=${alteraOrdem}`;
  let temDia = false, temOrdem = false;
  geral.linhas = geral.linhas.map((l) => {
    if (l.startsWith(`${dia}=`)) { temDia = true; return linhaDia; }
    if (l.startsWith(`AlteraOrdem-${dia}=`)) { temOrdem = true; return linhaOrdem; }
    return l;
  });
  if (!temDia || !temOrdem) {
    let fim = geral.linhas.length;
    while (fim > 0 && geral.linhas[fim - 1].trim() === '') fim--;
    const extra = [];
    if (!temDia) extra.push(linhaDia);
    if (!temOrdem) extra.push(linhaOrdem);
    geral.linhas.splice(fim, 0, ...extra);
  }

  const manter = secoes.filter((s) => !s.nome || (!apagar.has(s.nome.toLowerCase()) && !novos.has(s.nome.toLowerCase())));
  let saida = [];
  for (const s of manter) {
    if (s.nome) saida.push(`[${s.nome}]`);
    saida.push(...s.linhas);
  }
  while (saida.length && saida[saida.length - 1].trim() === '') saida.pop();
  for (const it of itens) saida.push('', ...itemParaIni(it));
  saida.push('');

  const tmp = arqLiturgia + '.preparar-culto.tmp';
  fs.writeFileSync(tmp, Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(saida.join('\r\n'), 'utf8')]));
  fs.renameSync(tmp, arqLiturgia);
  return { backup, substituidos: antigos.length };
}

// --------------------------------------------------------------- zip (.llja)

// Zip "stored" (sem compressão), como o próprio LouvorJA grava. Nomes em ASCII.
function gravarZip(destino, entradas) {
  const fd = fs.openSync(destino, 'w');
  let pos = 0;
  const central = [];
  const escreve = (buf) => { fs.writeSync(fd, buf); pos += buf.length; };
  const dosTempo = (() => {
    const d = new Date();
    return { t: (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1),
      d: ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate() };
  })();
  for (const e of entradas) {
    const nome = Buffer.from(e.nome, 'utf8');
    let crc = 0, tam = 0;
    if (e.dados) { crc = zlib.crc32(e.dados); tam = e.dados.length; }
    else {
      const f = fs.openSync(e.arquivo, 'r'); const b = Buffer.alloc(8 << 20); let n;
      while ((n = fs.readSync(f, b, 0, b.length)) > 0) { crc = zlib.crc32(b.subarray(0, n), crc); tam += n; }
      fs.closeSync(f);
    }
    if (tam >= 0xffffffff) throw new Error('Arquivo grande demais para o pacote: ' + e.nome);
    const inicio = pos;
    const h = Buffer.alloc(30);
    h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(0x0800, 6); h.writeUInt16LE(0, 8);
    h.writeUInt16LE(dosTempo.t, 10); h.writeUInt16LE(dosTempo.d, 12);
    h.writeUInt32LE(crc >>> 0, 14); h.writeUInt32LE(tam, 18); h.writeUInt32LE(tam, 22);
    h.writeUInt16LE(nome.length, 26); h.writeUInt16LE(0, 28);
    escreve(h); escreve(nome);
    if (e.dados) escreve(e.dados);
    else {
      const f = fs.openSync(e.arquivo, 'r'); const b = Buffer.alloc(8 << 20); let n;
      while ((n = fs.readSync(f, b, 0, b.length)) > 0) escreve(b.subarray(0, n));
      fs.closeSync(f);
    }
    if (pos >= 0xffffffff) throw new Error('Pacote grande demais (mais de 4 GB).');
    central.push({ nome, crc, tam, inicio });
  }
  const ini = pos;
  for (const c of central) {
    const h = Buffer.alloc(46);
    h.writeUInt32LE(0x02014b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(20, 6); h.writeUInt16LE(0x0800, 8);
    h.writeUInt16LE(0, 10); h.writeUInt16LE(dosTempo.t, 12); h.writeUInt16LE(dosTempo.d, 14);
    h.writeUInt32LE(c.crc >>> 0, 16); h.writeUInt32LE(c.tam, 20); h.writeUInt32LE(c.tam, 24);
    h.writeUInt16LE(c.nome.length, 28); h.writeUInt32LE(c.inicio, 42);
    escreve(h); escreve(c.nome);
  }
  const fim = Buffer.alloc(22);
  fim.writeUInt32LE(0x06054b50, 0); fim.writeUInt16LE(central.length, 8); fim.writeUInt16LE(central.length, 10);
  fim.writeUInt32LE(pos - ini, 12); fim.writeUInt32LE(ini, 16);
  escreve(fim);
  fs.closeSync(fd);
}

// ------------------------------------------------------------------- main

let cfgGlobal;

async function main() {
  const cfg = cfgGlobal = lerConfig();
  const modo = opt('--avulsa') ? 'avulsa' : 'dia';
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  try {
    console.log('=== Preparar culto para o LouvorJA ===');
    const prog = await escolherProgramacao(cfg, rl);
    const [ano, mes, dd] = prog.data.split('-').map(Number);
    const dia = new Date(ano, mes - 1, dd).getDay() + 1; // 1 = domingo ... 7 = sábado
    console.log(`\nMontando: ${prog.titulo} — ${NOMES_DIAS[dia - 1]}, ${dataBR(prog.data)} ${String(prog.horario_inicio ?? '').slice(0, 5)}`);

    const itensSite = await supa(cfg, `programacao_itens?select=ordem,atividade,midia,responsavel,observacao&programacao_id=eq.${prog.id}&order=ordem.asc`);
    if (!itensSite.length) throw new Error('A programação não tem itens visíveis.');

    const db = abrirBanco(cfg);
    const base = carregarMusicas(db);
    db.close();

    const pastaSaida = expande(cfg.pastaSaida);
    const pastaTrabalho = path.join(pastaSaida, '_trabalho');
    fs.mkdirSync(pastaTrabalho, { recursive: true });

    let informativo = null;
    if (itensSite.some((i) => /informativo/i.test(i.atividade ?? ''))) {
      const inf = await obterInformativo(cfg, prog.data, pastaTrabalho);
      if (inf) {
        // guarda o vídeo numa pasta fixa: no modo "dia" o LouvorJA aponta para ele
        const pastaInf = expande(cfg.informativo?.pastaInformativos ?? '%USERPROFILE%\\LouvorJA-Culto\\informativos');
        fs.mkdirSync(pastaInf, { recursive: true });
        const fixo = path.join(pastaInf, `informativo_${String(dd).padStart(2, '0')}${String(mes).padStart(2, '0')}${String(ano).slice(2)}${path.extname(inf.video).toLowerCase()}`);
        if (path.resolve(inf.video) !== path.resolve(fixo)) fs.copyFileSync(inf.video, fixo);
        informativo = { video: fixo, origem: inf.origem };
        console.log('Informativo: ' + inf.origem);
      } else {
        avisa(`Também não achei o Informativo na pasta Downloads (arquivo com "informativo" no nome, dos últimos ${cfg.informativo?.diasParaTras ?? 14} dias). O item ficou sem vídeo.`);
      }
    }
    fs.rmSync(path.join(pastaTrabalho, 'informativo_extraido'), { recursive: true, force: true });

    let provai = null;
    if (itensSite.some((i) => /provai\s*e\s*vede/i.test(i.atividade ?? ''))) provai = acharProvai(cfg, prog.data);

    const letras = listarLetrasModificadas(cfg);
    const { itens, pacote } = montarItens(prog, itensSite, base, informativo, provai, letras, modo);

    console.log(`\nLiturgia (${itens.length} itens):`);
    for (const i of itens) {
      if (i.tipo === 'arquivo' && !i.dir) { console.log(`  ${''.padEnd(7)}  ${i.item}`); continue; }
      const tipo = { musica: 'MÚSICA', arquivo: 'ARQUIVO', 'itens-agendados': 'AGEND.', anotacao: '' }[i.tipo] ?? i.tipo;
      console.log(`  ${tipo.padEnd(7)}  ${i.item}${i.subitem && i.tipo !== 'anotacao' ? '  →  ' + i.subitem : i.subitem ? '  (' + i.subitem + ')' : ''}`);
    }
    if (avisos.length) {
      console.log('\nATENÇÃO:');
      for (const a of avisos) console.log('  - ' + a);
    }

    if (modo === 'dia') {
      const arqLit = optVal('--arquivo-liturgia') ?? path.join(expande(cfg.pastaDadosLouvorJA), 'liturgia.ja');
      if (!opt('--auto')) {
        const r = (await rl.question(`\nGravar no LouvorJA, na liturgia de ${NOMES_DIAS[dia - 1]}? O que estiver nesse dia será substituído (fica um backup). [S/n] `)).trim().toLowerCase();
        if (!(r === '' || r === 's' || r === 'sim')) { console.log('Nada foi gravado.'); return; }
      }
      const res = gravarNoDia(cfg, arqLit, dia, itens);
      console.log(`\nPronto! Liturgia gravada em ${NOMES_DIAS[dia - 1]} (${res.substituidos} itens antigos substituídos).`);
      console.log(`Backup: ${res.backup}`);
      console.log(`No LouvorJA, abra a Liturgia e clique em ${NOMES_DIAS[dia - 1]} para ver.`);
      return;
    }

    // modo --avulsa: pacote .llja, que o LouvorJA importa na guia Avulsa
    const manifesto = { schema: 1, exportedAt: new Date().toISOString(), name: `${prog.titulo} ${dataBR(prog.data)}`, color: COR_PADRAO, items: itens };
    const destino = path.join(pastaSaida, `culto-${prog.data}.llja`);
    console.log('\nGravando o pacote...');
    gravarZip(destino, [{ nome: 'liturgia.json', dados: Buffer.from(JSON.stringify(manifesto, null, 2), 'utf8') }, ...pacote]);
    console.log(`Arquivo: ${destino}`);
    if (!opt('--nao-abrir')) {
      const r = opt('--auto') ? 's' : (await rl.question('\nAbrir no LouvorJA agora? A liturgia vai para a guia Avulsa. [S/n] ')).trim().toLowerCase();
      if (r === '' || r === 's' || r === 'sim') {
        spawn('cmd.exe', ['/c', 'start', '""', destino], { detached: true, stdio: 'ignore' }).unref();
        console.log('Aberto. Confira a guia Avulsa no LouvorJA.');
      }
    }
  } finally {
    rl.close();
  }
}

// Aberto pelo link, a janela fecha sozinha no fim: espera o Enter para dar
// tempo de ler o resumo.
async function esperaEnter() {
  if (!VIA_LINK) return;
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  await rl.question('\nAperte Enter para fechar.');
  rl.close();
}

main()
  .catch((e) => {
    console.error('\nERRO: ' + (e?.message ?? e));
    process.exitCode = 1;
  })
  .finally(esperaEnter);
