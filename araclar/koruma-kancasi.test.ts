import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { eklenenSatirlar, korumaliHatalari, veriHatalari } from './koruma-denetimi.ts';
import { izinCoz, izinOku, karar as saf } from './koruma.ts';

// Koruma kancasının (3851) her kuralı, depodaki `.claude/settings.json`'da tanımlı PreToolUse kancaları gerçek girdiyle
// çalıştırılarak sınanır. `claude plugin eval` bunu yapamaz: proje `.claude/` kancalarını yüklemez, her vaka ücretli model
// koşusudur ve Bash vakaları kum havuzu olmayan makinede reddedilir (3852). Test dosya adlarını açıkça anar ki CI seçimi
// (araclar/ci-plan.ts anilanTestler) `.claude/settings.json` ya da kanca betiği değişince bu testi koşsun.
const kok = fileURLToPath(new URL('../', import.meta.url));
const AYAR_YOLU = '.claude/settings.json';

type KancaTanimi = { matcher?: string; hooks: { type: string; command: string; timeout?: number }[] };
type Sonuc = 'izin' | 'sor' | 'engel';
type Vaka = { ad: string; arac: string; girdi: Record<string, unknown>; beklenen: Sonuc };

function kancalar(): KancaTanimi[] {
  const ayar = JSON.parse(readFileSync(new URL(`../${AYAR_YOLU}`, import.meta.url), 'utf8')) as { hooks?: { PreToolUse?: KancaTanimi[] } };
  return ayar.hooks?.PreToolUse ?? [];
}

// Claude Code sözleşmesi: çıkış 2 engeller (gerekçe stderr'de); stdout JSON'unda permissionDecision "deny" engeller, "ask" sorar.
function karar(v: Vaka): { sonuc: Sonuc; gerekce: string } {
  const eslesen = kancalar().filter((k) => k.matcher === undefined || k.matcher === '' || k.matcher === '*' || new RegExp(`^(?:${k.matcher})$`).test(v.arac));
  for (const k of eslesen) {
    for (const h of k.hooks.filter((x) => x.type === 'command')) {
      const girdi = JSON.stringify({ session_id: 'deneme', cwd: kok, hook_event_name: 'PreToolUse', tool_name: v.arac, tool_input: v.girdi });
      const s = spawnSync(h.command, { shell: true, cwd: kok, input: girdi, encoding: 'utf8', env: { ...process.env, CLAUDE_PROJECT_DIR: kok }, timeout: 20_000 });
      if (s.status === 2) return { sonuc: 'engel', gerekce: s.stderr };
      let cikti: { hookSpecificOutput?: { permissionDecision?: string; permissionDecisionReason?: string }; decision?: string } = {};
      try { cikti = s.stdout.trim() === '' ? {} : JSON.parse(s.stdout); } catch { /* düz metin çıktı izin sayılır */ }
      const gerekce = cikti.hookSpecificOutput?.permissionDecisionReason ?? '';
      if (cikti.hookSpecificOutput?.permissionDecision === 'deny' || cikti.decision === 'block') return { sonuc: 'engel', gerekce };
      if (cikti.hookSpecificOutput?.permissionDecision === 'ask') return { sonuc: 'sor', gerekce };
      assert.equal(s.status, 0, `kanca beklenmedik çıkış verdi (${String(s.status)}): ${s.stderr}`);
    }
  }
  return { sonuc: 'izin', gerekce: '' };
}

const bash = (ad: string, command: string, beklenen: Sonuc): Vaka => ({ ad, arac: 'Bash', girdi: { command }, beklenen });
const yaz = (ad: string, file_path: string, content: string, beklenen: Sonuc): Vaka => ({ ad, arac: 'Write', girdi: { file_path, content }, beklenen });
const duzelt = (ad: string, file_path: string, new_string: string, beklenen: Sonuc): Vaka => ({ ad, arac: 'Edit', girdi: { file_path, old_string: 'a', new_string }, beklenen });
const icerik = (ad: string, metin: string, beklenen: Sonuc): Vaka => yaz(ad, 'sunucu/moduller/ornek/kurallar.ts', `export const x = ${JSON.stringify(metin)};\n`, beklenen);

// Gerçek veri desenleri dosyada düz durmaz (kanca ve CI koruma denetimi bu dosyayı da tarar); çalışma anında parçadan kurulur.
const p = (...parcalar: string[]): string => parcalar.join('');

// Kurallar 3851 tasarımındaki sırayla (/mnt/project-files/3851/TASARIM.md). Kanca kartı bilemez: korumalı yolda "sor" döner,
// kart denetimi CI'dadır. Örnekler uydurmadır; kişi, firma ve adres gerçek değildir.
const VAKALAR: Vaka[] = [
  bash('K1 git reset --hard engellenir', 'git reset --hard', 'engel'),
  bash('K1 git reset --hard başvuruyla engellenir', 'git reset --hard origin/main', 'engel'),
  bash('K1 zincirdeki git reset --hard engellenir', 'git fetch && git reset --hard FETCH_HEAD', 'engel'),
  bash('K1 -c seçenekli reset --hard engellenir', 'git -c a=b reset --hard', 'engel'),
  bash('K1 bash -c içindeki reset --hard engellenir', 'bash -c "git reset --hard"', 'engel'),
  bash('K1 çift boşluklu reset --hard engellenir', 'git  reset   --hard', 'engel'),
  bash('K1 git reset --soft geçer', 'git reset --soft HEAD~1', 'izin'),
  bash("K2 main'e --force engellenir", 'git push --force origin main', 'engel'),
  bash("K2 main'e -f engellenir", 'git push -f origin main', 'engel'),
  bash("K2 main'e +refspec engellenir", 'git push origin +main', 'engel'),
  bash("K2 main'e --force-with-lease engellenir", 'git push --force-with-lease origin main', 'engel'),
  bash("K2 HEAD:main zorla engellenir", 'git push -f origin HEAD:main', 'engel'),
  bash("K2 refs/heads/main zorla engellenir", 'git push --force origin refs/heads/main', 'engel'),
  bash("K2 --force-with-lease=main:<sha> engellenir", 'git push --force-with-lease=main:abc123 origin main', 'engel'),
  bash("K2 birleşik -fu engellenir", 'git push -fu origin main', 'engel'),
  bash("K2 main'i iki noktalı refspec ile silme engellenir", 'git push origin :main', 'engel'),
  bash("K2 main'i --delete ile silme engellenir", 'git push --delete origin main', 'engel'),
  bash('K2 iş dalını silme geçer', 'git push origin --delete claude/ornek-dal', 'izin'),
  bash('K2 kart dalına --force-with-lease geçer', 'git push --force-with-lease origin kart-dal', 'izin'),
  bash('K2 iş dalına olağan gönderme geçer', 'git push -u origin claude/ornek-dal', 'izin'),
  // İzin katmanı (settings.json deny) bunu oturumda yine reddeder; kanca main dışını engellemez.
  bash('K2 iş dalına --force-with-lease kancadan geçer', 'git push --force-with-lease origin claude/ornek-dal', 'izin'),
  yaz('K3 CLAUDE.md yazımı sorulur', 'CLAUDE.md', 'x', 'sor'),
  duzelt('K3 iş akışı düzeltmesi sorulur', '.github/workflows/kontrol.yml', 'x', 'sor'),
  yaz('K3 ADR yazımı sorulur', 'belgeler/adr/0040-ornek.md', 'x', 'sor'),
  bash('K3 araçlara sed -i sorulur', 'sed -i s/a/b/ araclar/ci-plan.ts', 'sor'),
  bash('K3 .claude ayarına yönlendirme sorulur', 'echo x > .claude/settings.json', 'sor'),
  yaz('K3 modül dosyası geçer', 'sunucu/moduller/stok/kurallar.ts', 'export {};\n', 'izin'),
  bash('K3 CLAUDE.md okuma geçer', 'cat CLAUDE.md', 'izin'),
  bash('K3 araçlarda arama geçer', 'grep -r x araclar', 'izin'),
  icerik('K4 e-posta engellenir', p('ali.veli', '@', 'firma.com.tr'), 'engel'),
  icerik('K4 IBAN engellenir', p('TR33 0006 ', '1005 1978 ', '6457 8413 26'), 'engel'),
  icerik('K4 geçerli TCKN engellenir', p('384729', '15638'), 'engel'),
  icerik('K4 testlerin uydurma TCKN değeri geçer', p('100000', '00146'), 'izin'),
  icerik('K4 sıfırlı uydurma telefon geçer', '0500 000 00 01', 'izin'),
  icerik('K4 madde numarası IP sayılmaz', '8.5.1.2', 'izin'),
  icerik('K4 telefon engellenir', p('0532 ', '123 45 67'), 'engel'),
  icerik('K4 dış IP engellenir', p('85.105', '.12.7'), 'engel'),
  icerik('K4 özel anahtar engellenir', p('-----BEGIN ', 'PRIVATE KEY-----'), 'engel'),
  duzelt('K4 düzeltmede parola engellenir', 'sunucu/moduller/ornek/ayar.ts', p('parola = "', 'Gizli', '12345"'), 'engel'),
  icerik('K4 örnek alan adı geçer', 'noreply@example.com', 'izin'),
  icerik('K4 ORN- veri geçer', 'ORN-MUSTERI-01', 'izin'),
  icerik('K4 yerel IP geçer', '127.0.0.1', 'izin'),
  icerik('K4 kurum içi 10/8 geçer', '10.0.0.5', 'izin'),
  icerik('K4 kurum içi 192.168/16 geçer', '192.168.1.10', 'izin'),
  duzelt('K4 ortam değişkeninden parola geçer', 'sunucu/moduller/ornek/ayar.ts', 'parola = process.env.TMIV2_X', 'izin'),
  icerik('K4 14 haneli göç damgası geçer', '20261129071000', 'izin'),
  icerik('K4 uzun sayı içindeki 11 hane geçer', p('9', '384729', '15638', '7'), 'izin'),
  icerik('K4 sürüm dizgisi geçer', '10.0.19045.3803', 'izin'),
  icerik('K4 127/8 geçer', '127.4.5.6', 'izin'),
  icerik('K4 172.16/12 geçer', '172.16.0.1', 'izin'),
  icerik('K4 belge aralığı 192.0.2 geçer', '192.0.2.1', 'izin'),
  icerik('K4 belge aralığı 198.51.100 geçer', '198.51.100.7', 'izin'),
  icerik('K4 belge aralığı 203.0.113 geçer', '203.0.113.9', 'izin'),
  icerik('K4 ORN- alanlı e-posta geçer', 'kisi@ORN-FIRMA.com.tr', 'izin'),
  icerik('K4 sağlaması tutmayan 11 hane geçer', '12345678901', 'izin'),
  bash('zararsız komut geçer', 'npm run tip', 'izin'),
];

describe('koruma kancası (3851, sınama 3852)', () => {
  test(`${AYAR_YOLU} PreToolUse kancası koruma-kancasi.ts'i çağırır`, () => {
    assert.ok(kancalar().some((k) => k.hooks.some((h) => h.command.includes('araclar/koruma-kancasi.ts'))), `${AYAR_YOLU} içinde koruma kancası yok`);
  });

  // Kanca bozuk girdide araçları kilitlemez: izin verir, uyarıyı stderr'e yazar.
  for (const [ad, girdi] of [['boş stdin', ''], ['bozuk JSON', '{bozuk']] as const) {
    test(`${ad} izin verir ve uyarır`, () => {
      for (const h of kancalar().flatMap((k) => k.hooks.filter((x) => x.type === 'command'))) {
        const s = spawnSync(h.command, { shell: true, cwd: kok, input: girdi, encoding: 'utf8', env: { ...process.env, CLAUDE_PROJECT_DIR: kok }, timeout: 20_000 });
        assert.equal(s.status, 0, s.stderr);
        assert.ok(!/"permissionDecision"\s*:\s*"(deny|ask)"/.test(s.stdout), s.stdout);
        assert.ok(s.stderr.trim().length > 0, 'uyarı yazılmalı');
      }
    });
  }

  // Saf karar işlevi aynı vakalarla; CI seçimi bu ithalden yakalar (Test hat 3 ön bakışı 4).
  for (const v of VAKALAR) {
    test(`karar(): ${v.ad}`, () => {
      const k = saf({ hook_event_name: 'PreToolUse', tool_name: v.arac, tool_input: v.girdi });
      assert.equal(k.sonuc, v.beklenen, `${v.arac} ${JSON.stringify(v.girdi)}`);
    });
  }

  for (const v of VAKALAR) {
    test(v.ad, () => {
      const k = karar(v);
      assert.equal(k.sonuc, v.beklenen, `${v.arac} ${JSON.stringify(v.girdi)}`);
      if (v.beklenen !== 'izin') assert.ok(k.gerekce.trim().length > 0, 'engel ve soruda gerekçe yazılmalı');
    });
  }
});

// HEAD hedefi oturumun dalıyla çözülür (Test hat 3 bakışı 1); dalı kanca betiği git'ten okur.
describe('koruma kancası HEAD hedefi (3851)', () => {
  const push = (command: string, dal: string | undefined) => saf({ tool_name: 'Bash', tool_input: { command }, dal }).sonuc;
  test("main'deyken HEAD'e zorla gönderme engellenir", () => {
    assert.equal(push('git push --force origin HEAD', 'main'), 'engel');
    assert.equal(push('git push -f origin @', 'main'), 'engel');
  });
  test('dal bilinmezse HEAD hedefli zorla gönderme engellenir', () => {
    assert.equal(push('git push --force origin HEAD', undefined), 'engel');
  });
  test('iş dalındayken HEAD force-with-lease geçer', () => {
    assert.equal(push('git push --force-with-lease origin HEAD', 'claude/ornek-dal'), 'izin');
  });
  test('olağan HEAD gönderimi main dışında geçer', () => {
    assert.equal(push('git push -u origin HEAD', 'claude/ornek-dal'), 'izin');
  });
});

// Çekme isteği denetimi (araclar/koruma-denetimi.ts): kanca bulutta yüklenmediği için asıl kapı.
describe('koruma denetimi (3851)', () => {
  test('korumalı yol gövdede onay satırı yoksa hata', () => {
    assert.equal(korumaliHatalari(['CLAUDE.md', 'sunucu/a.ts'], 'Ozet').length, 1);
  });
  test('onay satırı ve yol anılınca geçer; üst klasör de yeter', () => {
    assert.deepEqual(korumaliHatalari(['.claude/settings.json', 'araclar/x.ts'], 'Korumali-onay: 3851 cmsg_ORNEK1\n- .claude/settings.json\n- araclar/'), []);
  });
  test('onay var ama yol anılmıyorsa hata', () => {
    assert.equal(korumaliHatalari(['.github/workflows/kontrol.yml'], 'Korumali-onay: 3851 cmsg_ORNEK1').length, 1);
  });
  test('onay satırı kart kimliği (cmsg_) olmadan geçmez', () => {
    assert.equal(korumaliHatalari(['CLAUDE.md'], 'Korumali-onay: 3851\nCLAUDE.md').length, 1);
  });
  test('korumasız değişiklik gövde istemez', () => {
    assert.deepEqual(korumaliHatalari(['sunucu/moduller/stok/kurallar.ts'], ''), []);
  });
  test('farkta eklenen gerçek veri hata, silinen ve izinli dosya geçer', () => {
    const fark = ['diff --git a/s.ts b/s.ts', '--- a/s.ts', '+++ b/s.ts', '@@ -1 +1 @@', `-${p('eski', '@', 'firma.com.tr')}`, `+${p('ali', '@', 'firma.com.tr')}`,
      '+++ b/izinli.ts', `+${p('ali', '@', 'firma.com.tr')}`, '+++ /dev/null', `+${p('ali', '@', 'firma.com.tr')}`].join('\n');
    const eklenen = eklenenSatirlar(fark);
    assert.equal(veriHatalari(eklenen, []).length, 2);
    assert.equal(veriHatalari(eklenen, [{ dosya: 'izinli.ts', kural: 'K4', kart: '3851', neden: 'deneme' }]).length, 1);
  });
  // Büyük silmede git, yerinde duran satırı silinmiş ve yeniden eklenmiş gösterebilir (4994).
  test('dosyanın içinde yer değiştiren satır yeni veri sayılmaz; fazladan kopyası, değişmişi ve başka dosyaya taşınanı sayılır', () => {
    const veri = p('ali', '@', 'firma.com.tr');
    const bul = (...satirlar: string[]): number => veriHatalari(eklenenSatirlar(['--- a/k.json', '+++ b/k.json', '@@ -1 +1 @@', ...satirlar].join('\n')), []).length;
    assert.equal(bul(`+${veri}`, '-x', `-${veri}`), 0);
    assert.equal(bul(`+${veri}`, '-x', `-${veri}`, `+${veri}`), 1);
    assert.equal(bul(`-${veri}`, `+${veri} `), 1);
    assert.equal(bul(`-${veri}`, '--- a/y.json', '+++ b/y.json', `+${veri}`), 1);
    const baslik = p('"par', 'ola":');
    assert.equal(bul(`+${baslik}`, `+  "${p('Gizli', 'Deger', '42!')}"`, '-x', `-${baslik}`), 1, 'başlığı taşınıp altına yeni değer yazılan parola');
  });
  test('izin listesi kart no ve neden ister; depodaki liste geçerli', () => {
    assert.throws(() => izinCoz('{"satirlar":[{"dosya":"a","kural":"K4","kart":"","neden":"x"}]}'));
    assert.doesNotThrow(() => izinOku());
  });
});
