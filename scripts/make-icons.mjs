/**
 * Gera os ícones do PWA.
 *
 * Escreve PNG direto com o zlib nativo em vez de adicionar uma dependência de
 * imagem a um projeto que tem três. Rodar isto regenera os três arquivos nos
 * tamanhos exatos que o manifest declara.
 *
 *   node scripts/make-icons.mjs
 *
 * A variante maskable recua a marca para a área segura, senão a máscara
 * circular de alguns sistemas corta as pontas do V.
 */
import fs from 'node:fs';
import zlib from 'node:zlib';

const TABELA = (() => {
  const t = new Int32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c; }
  return t;
})();
const crc32 = buf => { let c = -1; for (const b of buf) c = TABELA[(c ^ b) & 0xFF] ^ (c >>> 8); return (c ^ -1) >>> 0; };

function chunk(tipo, dados) {
  const len = Buffer.alloc(4); len.writeUInt32BE(dados.length);
  const corpo = Buffer.concat([Buffer.from(tipo, 'ascii'), dados]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(corpo));
  return Buffer.concat([len, corpo, crc]);
}

function png(largura, altura, rgba) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(largura, 0); ihdr.writeUInt32BE(altura, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  const linhas = Buffer.alloc(altura * (1 + largura * 4));
  for (let y = 0; y < altura; y++) {
    linhas[y * (1 + largura * 4)] = 0;
    rgba.copy(linhas, y * (1 + largura * 4) + 1, y * largura * 4, (y + 1) * largura * 4);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(linhas, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/** O V do VEXA, como polígono em coordenadas de 0 a 1. */
const V = [
  [0.17, 0.21], [0.36, 0.21], [0.50, 0.58], [0.64, 0.21],
  [0.83, 0.21], [0.58, 0.81], [0.42, 0.81],
];

const dentroDoPoligono = (px, py, pol) => {
  let dentro = false;
  for (let i = 0, j = pol.length - 1; i < pol.length; j = i++) {
    const [xi, yi] = pol[i], [xj, yj] = pol[j];
    if ((yi > py) !== (yj > py) && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) dentro = !dentro;
  }
  return dentro;
};

/** Distância até o retângulo arredondado, para a borda e o antisserrilhado. */
const bordaArredondada = (px, py, raio) => {
  const dx = Math.abs(px - 0.5) - (0.5 - raio);
  const dy = Math.abs(py - 0.5) - (0.5 - raio);
  const fora = Math.hypot(Math.max(dx, 0), Math.max(dy, 0));
  return fora - raio + Math.min(Math.max(dx, dy), 0);
};

const mistura = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * Math.min(1, Math.max(0, t))));

function desenha(tamanho, { maskable = false } = {}) {
  const fundo = [10, 10, 15];
  const roxoClaro = [168, 85, 247];
  const roxoEscuro = [109, 40, 217];
  const borda = [76, 42, 133];
  const raio = maskable ? 0.5 : 0.22;
  const margem = maskable ? 0.1 : 0;   // a área segura do ícone maskable
  const rgba = Buffer.alloc(tamanho * tamanho * 4);

  for (let y = 0; y < tamanho; y++) {
    for (let x = 0; x < tamanho; x++) {
      const px = (x + 0.5) / tamanho, py = (y + 0.5) / tamanho;
      const d = bordaArredondada(px, py, raio);
      const i = (y * tamanho + x) * 4;

      if (d > 0.004) { rgba[i + 3] = 0; continue; }

      let cor = d > -0.012 ? borda : fundo;
      const vx = (px - 0.5) / (1 - margem * 2) + 0.5;
      const vy = (py - 0.5) / (1 - margem * 2) + 0.5;
      if (dentroDoPoligono(vx, vy, V)) cor = mistura(roxoClaro, roxoEscuro, (vx + vy) / 2);

      rgba[i] = cor[0]; rgba[i + 1] = cor[1]; rgba[i + 2] = cor[2];
      rgba[i + 3] = d > 0 ? Math.round(255 * (1 - d / 0.004)) : 255;
    }
  }
  return png(tamanho, tamanho, rgba);
}

fs.writeFileSync('public/icons/icon-192.png', desenha(192));
fs.writeFileSync('public/icons/icon-512.png', desenha(512));
fs.writeFileSync('public/icons/icon-maskable-512.png', desenha(512, { maskable: true }));
for (const f of ['icon-192.png', 'icon-512.png', 'icon-maskable-512.png']) {
  console.log('  public/icons/' + f + ':', fs.statSync('public/icons/' + f).size, 'bytes');
}
