import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { lookup as adCoz, type LookupAddress } from 'node:dns';
import http from 'node:http';
import https from 'node:https';
import { isIP, type LookupFunction } from 'node:net';
import { homedir, networkInterfaces, uptime } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { kurumIciMi } from '#cekirdek/kurum-ici.ts';
import { ACILIS_PAYI_MS, GUNCELLEME_ISARETI, gunlukDosyasi, guncellemeSuruyorMu } from './bekci.ts';
import { GOC_KIMLIGI, ortamiYukle } from './ortam.ts';

// Dış bekçi (`npm run dis-bekci`, kart 1665, karar 1672 a): sunucudan ve bekçiden bağımsız, Görev Zamanlayıcı'nın dakikada bir
// açtığı tek turluk yoklama. Uygulama, bekçi ya da vekil düşünce uygulama içi uyarı da düşer; bu araç sağlık ucuna dışarıdan
// bakar ve arızayı Windows olay günlüğüne yazar, bilgi işlemin izleme aracı oradan alır (1618 a). Paket yoktur.

const kok = fileURLToPath(new URL('../', import.meta.url));

export const OLAY_KAYNAGI = 'TMIV2';
// Sunucunun kendi hata olayı 100, güvenlik alarmı 200'dür (sunucu/cekirdek/olay-gunlugu.ts); dış bekçi ayrı süzülsün diye 300 ve 301.
export const ARIZA_OLAY_KIMLIGI = '300';
export const DUZELDI_OLAY_KIMLIGI = '301';
export const YOKLAMA_SURESI_MS = 10_000;
// Bekçinin yeniden açması (5-60 sn) ve kısa takılma arıza sayılmasın: art arda bu kadar turda (dakikada bir) bozuksa yazılır.
export const ARIZA_ESIGI = 3;
// Süren arıza unutulmasın, olay günlüğü de dolmasın.
export const HATIRLATMA_MS = 60 * 60_000;
const METIN_EN_COK = 800;

export type Sonuc = { tur: 'ok' } | { tur: 'vt-yok' } | { tur: 'beklenmeyen'; durum: number } | { tur: 'cevapsiz'; neden: string };

export interface Hedef { ad: 'sunucu' | 'vekil'; adres: string }

export interface Durum {
  ardArda: number;
  // Olay günlüğüne arıza yazıldıysa ilk arızalı turun zamanı (ms); düzelince null.
  arizaBaslangici: number | null;
  sonOlay: number | null;
  sonNeden: string | null;
}

export const BOS_DURUM: Durum = { ardArda: 0, arizaBaslangici: null, sonOlay: null, sonNeden: null };

export interface Olay { tur: 'ERROR' | 'INFORMATION'; kimlik: string; metin: string }

export function sonucCoz(durum: number | null, neden: string | null): Sonuc {
  if (durum === null) return { tur: 'cevapsiz', neden: neden ?? 'bilinmiyor' };
  if (durum === 200) return { tur: 'ok' };
  // Sağlık ucu veritabanına ulaşamayınca 503 döner (sunucu/moduller/saglik/uclar.ts).
  if (durum === 503) return { tur: 'vt-yok' };
  return { tur: 'beklenmeyen', durum };
}

function sonucMetni(h: Hedef, s: Sonuc): string | null {
  const ad = h.ad === 'sunucu' ? 'Sunucu' : 'Vekil üzerinden sunucu';
  switch (s.tur) {
    case 'ok': return null;
    case 'vt-yok': return `${ad} açık ama veritabanına ulaşamıyor (503).`;
    case 'beklenmeyen': return `${ad} sağlık ucuna beklenmeyen cevap verdi (${String(s.durum)}).`;
    case 'cevapsiz': return `${ad} cevap vermiyor (${s.neden}).`;
  }
}

const dakika = (ms: number): number => Math.max(1, Math.round(ms / 60_000));

// Saf karar: yeni durum ve yazılacak olay. Olay yalnız arıza eşiği aşılınca, arızanın nedeni değişince, saatte bir hatırlatmada
// ve düzelince yazılır.
export function karar(onceki: Durum, sonuclar: ReadonlyArray<{ hedef: Hedef; sonuc: Sonuc }>, simdi: number): { durum: Durum; olay: Olay | null } {
  const nedenler = sonuclar.map((s) => sonucMetni(s.hedef, s.sonuc)).filter((m): m is string => m !== null);
  if (nedenler.length === 0) {
    const durum = { ...BOS_DURUM };
    if (onceki.arizaBaslangici === null) return { durum, olay: null };
    return {
      durum,
      olay: { tur: 'INFORMATION', kimlik: DUZELDI_OLAY_KIMLIGI, metin: `TMIV2 dış bekçi: sunucu yeniden cevap veriyor; arıza yaklaşık ${String(dakika(simdi - onceki.arizaBaslangici))} dk sürdü.` },
    };
  }
  const neden = nedenler.join(' ');
  const ardArda = onceki.ardArda + 1;
  if (ardArda < ARIZA_ESIGI) return { durum: { ...onceki, ardArda, sonNeden: neden }, olay: null };
  const baslangic = onceki.arizaBaslangici ?? simdi - (ARIZA_ESIGI - 1) * 60_000;
  const yaz = onceki.arizaBaslangici === null || neden !== onceki.sonNeden || onceki.sonOlay === null || simdi - onceki.sonOlay >= HATIRLATMA_MS;
  const durum: Durum = { ardArda, arizaBaslangici: baslangic, sonOlay: yaz ? simdi : onceki.sonOlay, sonNeden: neden };
  if (!yaz) return { durum, olay: null };
  const sure = onceki.arizaBaslangici === null ? '' : ` Arıza yaklaşık ${String(dakika(simdi - baslangic))} dk sürüyor.`;
  return { durum, olay: { tur: 'ERROR', kimlik: ARIZA_OLAY_KIMLIGI, metin: olayMetniTemizle(`TMIV2 dış bekçi: ${neden}${sure}`) } };
}

// Tırnak ve satır sonu komut satırında bozulmasın.
export function olayMetniTemizle(metin: string): string {
  return metin.replace(/"/g, '').replace(/[\r\n]+/g, ' ').slice(0, METIN_EN_COK);
}

export function olayArgumanlari(o: Olay): string[] {
  return ['/T', o.tur, '/ID', o.kimlik, '/L', 'APPLICATION', '/SO', OLAY_KAYNAGI, '/D', o.metin];
}

function yalinAdres(metin: string, ad: string): URL | { hata: string } {
  let url: URL;
  try {
    url = new URL(metin);
  } catch {
    return { hata: `${ad} geçerli bir adres değil.` };
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return { hata: `${ad} http ya da https olmalı.` };
  if (url.username !== '' || url.password !== '' || url.pathname !== '/' || url.search !== '' || url.hash !== '') return { hata: `${ad} yalnız şema, ad ve kapı taşır.` };
  return url;
}

// Vekil adresi yalnız ortam değişkenindedir ve kurum içi olmalıdır (CLAUDE.md kırmızı çizgi); yol, sorgu ve kimlik bilgisi taşımaz.
export function hedefleriKur(env: NodeJS.ProcessEnv): { hedefler: Hedef[] } | { hata: string } {
  const portMetni = env['TMIV2_PORT']?.trim() || '4100';
  const port = Number(portMetni);
  if (!Number.isInteger(port) || port < 1 || port > 65_535) return { hata: `TMIV2_PORT geçersiz: ${portMetni}` };
  const hedefler: Hedef[] = [{ ad: 'sunucu', adres: `http://127.0.0.1:${String(port)}/api/saglik` }];
  const vekil = env['TMIV2_DIS_BEKCI_VEKIL']?.trim() ?? '';
  if (vekil === '') return { hedefler };
  const url = yalinAdres(vekil, 'TMIV2_DIS_BEKCI_VEKIL');
  if ('hata' in url) return url;
  if (!kurumIciMi(url.hostname)) return { hata: 'TMIV2_DIS_BEKCI_VEKIL kurum içi olmalı (özel IP ya da tek parçalı ad).' };
  hedefler.push({ ad: 'vekil', adres: `${url.origin}/api/saglik` });
  return { hedefler };
}

export function durumOku(metin: string | null): Durum {
  if (metin === null) return { ...BOS_DURUM };
  try {
    const d = JSON.parse(metin) as Partial<Durum>;
    const sayiMi = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
    return {
      ardArda: sayiMi(d.ardArda) && d.ardArda >= 0 ? Math.floor(d.ardArda) : 0,
      arizaBaslangici: sayiMi(d.arizaBaslangici) ? d.arizaBaslangici : null,
      sonOlay: sayiMi(d.sonOlay) ? d.sonOlay : null,
      sonNeden: typeof d.sonNeden === 'string' ? d.sonNeden : null,
    };
  } catch {
    return { ...BOS_DURUM };
  }
}

async function yokla(adres: string): Promise<Sonuc> {
  try {
    const cevap = await fetch(adres, { signal: AbortSignal.timeout(YOKLAMA_SURESI_MS) });
    await cevap.arrayBuffer();
    return sonucCoz(cevap.status, null);
  } catch (hata) {
    const neden = (hata as { cause?: { code?: unknown } }).cause?.code;
    const ad = (hata as { name?: unknown }).name;
    return sonucCoz(null, typeof neden === 'string' ? neden : ad === 'TimeoutError' ? `${String(YOKLAMA_SURESI_MS / 1000)} sn içinde cevap yok` : 'bağlantı kurulamadı');
  }
}

function olayYaz(o: Olay): Promise<void> {
  return new Promise((coz, reddet) => {
    execFile('eventcreate', olayArgumanlari(o), { timeout: 10_000, windowsHide: true }, (hata) => {
      if (hata) reddet(hata);
      else coz();
    });
  });
}

function guncellemeSuruyor(env: NodeJS.ProcessEnv): boolean {
  const dizin = env['TMIV2_GUNCELLEME_DIZINI']?.trim() ?? '';
  if (dizin === '') return false;
  try {
    return guncellemeSuruyorMu(statSync(path.join(dizin, GUNCELLEME_ISARETI)).mtimeMs, Date.now());
  } catch {
    return false;
  }
}

// Çıkış kodu Görev Zamanlayıcı'nın "Son çalışma sonucu"nda görünür: 0 tur tamam (arıza olsa da yazıldı), 1 ayar hatası, 2 olay yazılamadı.
async function tekTur(): Promise<number> {
  const env: NodeJS.ProcessEnv = { ...process.env };
  ortamiYukle(kok, env, undefined, GOC_KIMLIGI);
  const kurulum = hedefleriKur(env);
  if ('hata' in kurulum) {
    process.stderr.write(`${kurulum.hata}\n`);
    return 1;
  }
  // Açılışta sunucu, bekçinin açılış payı dolmadan cevap vermeyebilir; güncelleme sırasında sunucu bilerek kapalıdır.
  if (uptime() * 1000 < ACILIS_PAYI_MS || guncellemeSuruyor(env)) return 0;
  const durumDosyasi = path.join(path.dirname(gunlukDosyasi(kok)), 'dis-bekci-durum.json');
  const onceki = durumOku(existsSync(durumDosyasi) ? readFileSync(durumDosyasi, 'utf8') : null);
  const sonuclar = await Promise.all(kurulum.hedefler.map(async (hedef) => ({ hedef, sonuc: await yokla(hedef.adres) })));
  const { durum, olay } = karar(onceki, sonuclar, Date.now());
  let kod = 0;
  if (olay !== null) {
    process.stdout.write(`${new Date().toISOString()} [dış bekçi] ${olay.metin}\n`);
    try {
      await olayYaz(olay);
    } catch (hata) {
      process.stderr.write(`Olay günlüğüne yazılamadı (kaynak ${OLAY_KAYNAGI} açık mı? kurulum/gunluk.md): ${hata instanceof Error ? hata.message : String(hata)}\n`);
      kod = 2;
    }
  }
  // Olay yazılamadıysa durum ilerlemez: sonraki tur aynı olayı yeniden dener.
  if (kod === 0) {
    mkdirSync(path.dirname(durumDosyasi), { recursive: true });
    writeFileSync(durumDosyasi, JSON.stringify(durum));
  }
  return kod;
}

// ---- Uzak kip (kart 5110): `node araclar/dis-bekci.ts --uzak https://<sunucu adı>:4101` ----
// Sunucu bilgisayarı kapanınca üstündeki bekçi de susar; bu kip fabrikadaki ikinci bir bilgisayarda koşar. Yalnız verilen adresi
// yoklar: .env okumaz, kendi makinesini yoklamaz, haberi Windows bildirimiyle gösterir.
export const UZAK_TARAYICI = 'TMIV2-Uzak-Bekci';
export type UzakTuru = 'ok' | 'sunucu' | 'ag';
export interface UzakDurum { tur: UzakTuru; ardArda: number; haber: Exclude<UzakTuru, 'ok'> | null; baslangic: number | null }
export const BOS_UZAK_DURUM: UzakDurum = { tur: 'ok', ardArda: 0, haber: null, baslangic: null };
export interface Haber { baslik: string; metin: string }

export function uzakAdres(argumanlar: readonly string[]): { adres: string } | { hata: string } {
  const [, metin, ...fazla] = argumanlar;
  if (metin === undefined || fazla.length > 0) return { hata: 'Kullanım: --uzak https://<sunucu adı>:4101' };
  const url = yalinAdres(metin, 'Adres');
  if ('hata' in url) return url;
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (host === 'localhost' || host === '::1' || host.startsWith('127.')) return { hata: 'Adres bu bilgisayarı gösteriyor; sunucunun adı ya da IP adresi yazılır.' };
  // Alan adı çözümlenince denetlenir (kurumIciCoz); sertifika adı yüzünden adres çoğu kurulumda alan adıdır.
  if (isIP(host) !== 0 && !kurumIciMi(host)) return { hata: 'Adres kurum içi olmalı.' };
  return { adres: `${url.origin}/api/saglik` };
}

// Ad kurum dışındaki bir adresi de gösterirse istek hiç çıkmaz: hangisine gidileceği bilinemez.
export const hepsiKurumIciMi = (adresler: readonly Pick<LookupAddress, 'address'>[]): boolean => adresler.length > 0 && adresler.every((a) => kurumIciMi(a.address));
export const kurumIciCoz: LookupFunction = (ad, secenek, bitti) => {
  adCoz(ad, { ...secenek, all: true }, (hata, adresler) => {
    if (hata !== null) { bitti(hata, ''); return; }
    const ilk = adresler[0];
    if (ilk === undefined || !hepsiKurumIciMi(adresler)) { bitti(Object.assign(new Error('Adres kurum dışını gösteriyor'), { code: 'KURUM_DISI' }), ''); return; }
    if (secenek.all === true) bitti(null, adresler);
    else bitti(null, ilk.address, ilk.family);
  });
};

// Kablo çekilince ya da kablosuz ağ düşünce adres kalmaz; 169.254 ağdan adres alınamadığını gösterir.
export function agVarMi(arayuzler: ReturnType<typeof networkInterfaces>): boolean {
  return Object.values(arayuzler).some((liste) => liste?.some((a) => !a.internal && !a.address.startsWith('169.254.') && !a.address.toLowerCase().startsWith('fe80:')) === true);
}

export function uzakTuru(sonuc: Sonuc, agVar: boolean): UzakTuru {
  if (sonuc.tur === 'ok') return 'ok';
  return sonuc.tur === 'cevapsiz' && !agVar ? 'ag' : 'sunucu';
}

const SERTIFIKA_HATASI = /\b(?:CERT_\w+|\w+_CERT|SELF_SIGNED_CERT_IN_CHAIN|UNABLE_TO_VERIFY_LEAF_SIGNATURE|UNABLE_TO_GET_ISSUER_CERT\w*|ERR_TLS_CERT_ALTNAME_INVALID)\b/;
const HABER_METNI: Record<Exclude<UzakTuru, 'ok'>, (neden: string) => Haber> = {
  sunucu: (neden) => (SERTIFIKA_HATASI.test(neden) ? {
    baslik: 'CORE MES sunucusunun sertifikası tanınmıyor', metin: `${neden} Sunucu bilgisayarı açık; sertifikanın süresine ve bu bilgisayarda tanındığına bakın.`,
  } : { baslik: 'CORE MES sunucusu yanıt vermiyor', metin: `${neden} Güncelleme yapılmıyorsa sunucu bilgisayarının açık olduğuna bakın.` }),
  ag: () => ({ baslik: 'Bu bilgisayar ağa ulaşamıyor', metin: 'CORE MES sunucusunun durumu bilinmiyor. Bu bilgisayarın ağ bağlantısına bakın.' }),
};

// Her tur tek satır yazar: elle kurarken bozuk adres ilk denemede görülür, haber ancak eşikte çıkar.
export function turSatiri(sonuc: Sonuc, durum: UzakDurum): string {
  if (sonuc.tur === 'ok') return 'sunucu yanıt verdi';
  const neden = durum.tur === 'ag' ? 'bu bilgisayar ağa ulaşamıyor'
    : sonuc.tur === 'cevapsiz' ? sonuc.neden : sonuc.tur === 'vt-yok' ? 'sunucu veritabanına ulaşamıyor (503)' : `beklenmeyen cevap (${String(sonuc.durum)})`;
  return `yanıt yok: ${neden}, ${durum.ardArda > ARIZA_ESIGI ? `${String(durum.ardArda)}. tur` : `${String(durum.ardArda)}/${String(ARIZA_ESIGI)}`}`;
}

// Aynı arıza üst üste ARIZA_ESIGI turda görülünce bir haber, düzelince bir haber; sürerken yinelenmez.
export function uzakKarar(onceki: UzakDurum, tur: UzakTuru, neden: string, simdi: number): { durum: UzakDurum; haber: Haber | null } {
  if (tur === 'ok') {
    const sure = onceki.baslangic === null ? '' : ` Yaklaşık ${String(dakika(simdi - onceki.baslangic))} dakika yanıt alınamadı.`;
    return { durum: { ...BOS_UZAK_DURUM }, haber: onceki.haber === null ? null : { baslik: 'CORE MES yeniden çalışıyor', metin: `Sunucu yanıt veriyor.${sure}` } };
  }
  const ardArda = tur === onceki.tur ? onceki.ardArda + 1 : 1;
  const durum: UzakDurum = { tur, ardArda, haber: onceki.haber, baslangic: onceki.baslangic ?? simdi };
  if (ardArda < ARIZA_ESIGI || onceki.haber === tur) return { durum, haber: null };
  return { durum: { ...durum, haber: tur }, haber: HABER_METNI[tur](neden) };
}

export function uzakDurumOku(metin: string | null): UzakDurum {
  try {
    const d = JSON.parse(metin ?? '') as Partial<UzakDurum>;
    const gecerli = (d.tur === 'ok' || d.tur === 'sunucu' || d.tur === 'ag') && Number.isInteger(d.ardArda) && (d.haber === null || d.haber === 'sunucu' || d.haber === 'ag')
      && (d.baslangic === null || Number.isFinite(d.baslangic));
    return gecerli ? (d as UzakDurum) : { ...BOS_UZAK_DURUM };
  } catch {
    return { ...BOS_UZAK_DURUM };
  }
}

export function uzakYokla(adres: string, sureMs = YOKLAMA_SURESI_MS): Promise<Sonuc> {
  return new Promise((coz) => {
    const istek = (adres.startsWith('https:') ? https : http).get(
      adres, { lookup: kurumIciCoz, headers: { 'user-agent': UZAK_TARAYICI }, signal: AbortSignal.timeout(sureMs) },
      (cevap) => { cevap.resume(); coz(sonucCoz(cevap.statusCode ?? null, null)); },
    );
    istek.on('error', (hata: NodeJS.ErrnoException) => { coz(sonucCoz(null, hata.name === 'AbortError' || hata.name === 'TimeoutError' ? `${String(sureMs / 1000)} sn içinde cevap yok` : hata.code ?? 'bağlantı kurulamadı')); });
  });
}

// Metinler ortam değişkeniyle geçer: komut satırına karışmaz. `reminder` bildirimi kişi kapatana dek ekranda kalır.
const BILDIRIM_BETIGI = [
  '$ErrorActionPreference = "Stop"',
  '[void][Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime]',
  '[void][Windows.Data.Xml.Dom.XmlDocument, Windows.Data.Xml.Dom, ContentType = WindowsRuntime]',
  '$x = New-Object Windows.Data.Xml.Dom.XmlDocument',
  "$x.LoadXml('<toast scenario=\"reminder\"><visual><binding template=\"ToastGeneric\"><text/><text/></binding></visual><actions><action activationType=\"system\" arguments=\"dismiss\" content=\"Tamam\"/></actions></toast>')",
  "$m = $x.GetElementsByTagName('text')",
  '[void]$m.Item(0).AppendChild($x.CreateTextNode($env:BEKCI_BASLIK))',
  '[void]$m.Item(1).AppendChild($x.CreateTextNode($env:BEKCI_METIN))',
  "$uygulama = '{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\\WindowsPowerShell\\v1.0\\powershell.exe'",
  '[Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier($uygulama).Show((New-Object Windows.UI.Notifications.ToastNotification $x))',
].join('; ');

function bildirimGoster(h: Haber): Promise<void> {
  return new Promise((coz, reddet) => {
    execFile(
      'powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(BILDIRIM_BETIGI, 'utf16le').toString('base64')],
      { timeout: 20_000, windowsHide: true, env: { ...process.env, BEKCI_BASLIK: h.baslik, BEKCI_METIN: h.metin } },
      (hata) => { if (hata) reddet(hata); else coz(); },
    );
  });
}

export interface UzakOrtami { durumDosyasi: string; yaz: (satir: string) => void; yokla: (adres: string) => Promise<Sonuc>; agVar: () => boolean; goster: (h: Haber) => Promise<void>; simdi: () => number }
const UZAK_ORTAMI: UzakOrtami = {
  durumDosyasi: path.join(homedir(), 'TMIV2-GUNLUK', 'uzak-bekci-durum.json'), yaz: (s) => { process.stdout.write(`${s}\n`); }, yokla: uzakYokla, agVar: () => agVarMi(networkInterfaces()), goster: bildirimGoster, simdi: () => Date.now(),
};

// Çıkış kodları tekTur ile aynıdır: 1 adres hatası, 2 bildirim gösterilemedi (sonraki tur yeniden dener).
export async function uzakTur(argumanlar: readonly string[], o: UzakOrtami = UZAK_ORTAMI): Promise<number> {
  const kurulum = uzakAdres(argumanlar);
  if ('hata' in kurulum) {
    process.stderr.write(`${kurulum.hata}\n`);
    return 1;
  }
  const onceki = uzakDurumOku(existsSync(o.durumDosyasi) ? readFileSync(o.durumDosyasi, 'utf8') : null);
  const sonuc = await o.yokla(kurulum.adres);
  const { durum, haber } = uzakKarar(onceki, uzakTuru(sonuc, o.agVar()), sonucMetni({ ad: 'sunucu', adres: kurulum.adres }, sonuc) ?? '', o.simdi());
  const satir = (metin: string): void => { o.yaz(`${new Date(o.simdi()).toISOString()} [uzak bekçi] ${metin}`); };
  satir(turSatiri(sonuc, durum));
  if (haber !== null) {
    satir(`${haber.baslik}: ${haber.metin}`);
    try {
      await o.goster(haber);
    } catch (hata) {
      process.stderr.write(`Bildirim gösterilemedi: ${hata instanceof Error ? hata.message : String(hata)}\n`);
      return 2;
    }
  }
  mkdirSync(path.dirname(o.durumDosyasi), { recursive: true });
  writeFileSync(o.durumDosyasi, JSON.stringify(durum));
  return 0;
}

const dogrudanKosuyor = process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (dogrudanKosuyor) {
  try {
    const argumanlar = process.argv.slice(2);
    process.exitCode = argumanlar[0] === '--uzak' ? await uzakTur(argumanlar) : await tekTur();
  } catch (hata) {
    process.stderr.write(`${hata instanceof Error ? hata.message : String(hata)}\n`);
    process.exitCode = 1;
  }
}
