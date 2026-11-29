import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { karar, KOK, izinOku, type IzinSatiri, type KancaGirdisi } from './koruma.ts';

// Claude Code PreToolUse kancası (3851 a; .claude/settings.json). Girdi stdin'de JSON; engel çıkış 2 ve stderr gerekçesi,
// soru stdout'ta permissionDecision "ask". Bozuk girdide izin verir ve uyarır: kancanın kendi hatası bütün araçları kilitlememeli.
// Proje kökü betiğin yeridir; oturum alt klasörde açılsa da yollar köke göre çözülür.

function oku(): string {
  try {
    return readFileSync(0, 'utf8');
  } catch {
    return '';
  }
}

const metin = oku();
let girdi: KancaGirdisi;
try {
  if (metin.trim() === '') throw new Error('boş girdi');
  girdi = JSON.parse(metin) as KancaGirdisi;
} catch (e) {
  process.stderr.write(`koruma kancası: girdi okunamadı (${(e as Error).message}); denetimsiz izin verildi.\n`);
  process.exit(0);
}

let izinler: IzinSatiri[] = [];
try {
  izinler = izinOku();
} catch (e) {
  process.stderr.write(`koruma kancası: ${(e as Error).message}; istisnasız denetlendi.\n`);
}

// Ayrık HEAD ya da okunamayan dal bilinmiyor sayılır; HEAD hedefli zorla gönderme o zaman main gibi engellenir.
function dalOku(): string | undefined {
  try {
    const dal = execFileSync('git', ['-C', KOK, 'rev-parse', '--abbrev-ref', 'HEAD'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    return dal === '' || dal === 'HEAD' ? undefined : dal;
  } catch {
    return undefined;
  }
}

const k = karar({ ...girdi, cwd: KOK, dal: dalOku() }, izinler);
if (k.sonuc === 'engel') {
  process.stderr.write(`${k.gerekce ?? 'koruma kancası engelledi'}\n`);
  process.exit(2);
}
if (k.sonuc === 'sor') {
  process.stdout.write(`${JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'ask', permissionDecisionReason: k.gerekce } })}\n`);
}
process.exit(0);
