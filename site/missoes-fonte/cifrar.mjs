// Cifra a apresentação com a senha (AES-GCM 256, chave por PBKDF2-SHA256).
// Uso: node cifrar.mjs <apresentacao.html> <saida.json>
// A senha vem de MISSOES_SENHA ou é pedida no terminal, sem aparecer na tela. Ela não é gravada.
import fs from 'node:fs';
import { webcrypto as c } from 'node:crypto';
const [, , entrada, saida] = process.argv;
async function pedirSenha() {
  if (process.env.MISSOES_SENHA) return process.env.MISSOES_SENHA;
  const tty = fs.openSync('/dev/tty', 'r+');
  const { execSync } = await import('node:child_process');
  const ler = (msg) => { fs.writeSync(tty, msg); execSync('stty -echo < /dev/tty'); let s = ''; const b = Buffer.alloc(1);
    while (fs.readSync(tty, b, 0, 1) === 1 && b[0] !== 10 && b[0] !== 13) s += b.toString(); execSync('stty echo < /dev/tty'); fs.writeSync(tty, '\n'); return s; };
  const a = ler('Senha da página /missoes: '), b = ler('Repita a senha: ');
  if (a !== b) { console.error('As senhas não conferem. Nada foi alterado.'); process.exit(1); }
  if (a.length < 6) { console.error('Use pelo menos 6 caracteres. Nada foi alterado.'); process.exit(1); }
  return a;
}
const senha = await pedirSenha();
const voltas = 310000;
const sal = c.getRandomValues(new Uint8Array(16)), iv = c.getRandomValues(new Uint8Array(12));
const base = await c.subtle.importKey('raw', new TextEncoder().encode(senha), 'PBKDF2', false, ['deriveBits']);
const bits = await c.subtle.deriveBits({ name: 'PBKDF2', salt: sal, iterations: voltas, hash: 'SHA-256' }, base, 256);
const k = await c.subtle.importKey('raw', bits, 'AES-GCM', false, ['encrypt']);
const dados = await c.subtle.encrypt({ name: 'AES-GCM', iv }, k, new TextEncoder().encode(fs.readFileSync(entrada, 'utf8')));
const b64 = (x) => Buffer.from(x).toString('base64');
fs.writeFileSync(saida, JSON.stringify({ sal: b64(sal), iv: b64(iv), voltas, dados: b64(dados) }));
console.log('Apresentação cifrada.');
