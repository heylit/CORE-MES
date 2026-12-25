import type { Db } from '#cekirdek/db.ts';
import { UygulamaHatasi } from '#cekirdek/hata.ts';
import type { MakineSeridiCevabi, TerminalDurumCevabi } from '#paylasilan/sozlesme/tezgah-deneme.ts';
import { makineler } from '../istasyonlar/disari.ts';
import { makineninEmirsizIsi, terminaldekindenBaskaIs } from '../smartes/disari.ts';
import { operatorUyarisiAcik } from '../uretim-emirleri/disari.ts';
import { artislar, durusBasi, sonCevrimSaniye } from './deneme-kurallar.ts';
import { eskiMi } from './kurallar.ts';
import { sayilmayanProgramlar } from './sayilmayan.ts';
import { aralikSaniye } from './servis.ts';
import { durumOrnekleri, durusEsigiDk, makineninEslemesi, sonDurumOrnegi, sonSayacSatirlari, seritOkumasi } from './sorgular.ts';
import { terminalDurumu } from './terminal-komut.ts';

const BOS = {
  durum: null, program: null, alarm: null, tezgah: null, terminal: null, fark: null, durumSn: null, okunduSn: null, eski: false, sonCevrimSn: null, isEmriId: null, yazilabilir: false,
  dusulebilir: false, durus: null,
} as const;
// Son çevrim için yeterli satır: araya giren deneme ve geri gidiş satırları dahil son iki üretim artışını bulur.
const CEVRIM_SATIRI = 20;
// Onay penceresini açan bekleme nedenleri (örnek terminaldeki ONAYLA_ACAR ve sunucudaki onayAcikMi ile aynı).
const ONAYA_ACIK: readonly TerminalDurumCevabi['bekleme'][] = ['buyuk-fark', 'asim'];

const saniye = (simdi: Date, an: string): number => Math.max(0, Math.floor((simdi.getTime() - Date.parse(an)) / 1000));

// Terminalin makine kodu onaylı eşlemeyle tezgâha bağlanır. Bilinmeyen ya da pasif makine eşlenmemiş sayılır; okuması olmayan tezgâhta
// değerler boştur ve terminal şerit çizmez, hata da göstermez. Fark ve yazılabilirlik örnek terminalin okumasıyla aynıdır (terminalDurumu).
// oku: farkın okuyucusu (testte araya giren iş değişimi için değiştirilir).
export async function makineSeridi(db: Db, makineKodu: string, simdi = new Date(), oku: typeof terminalDurumu = terminalDurumu): Promise<MakineSeridiCevabi> {
  const m = (await makineler(db, { pasiflerDahil: false })).find((x) => x.kod === makineKodu);
  // 4623 B4b: SmartES'te çalışan ama CORE'da emri olmayan iş; tezgâh eşlemesinden bağımsız (şerit yalnız bu satırı çizer).
  const smartesEmirsiz = m === undefined ? null : await makineninEmirsizIsi(db, m.id, simdi);
  const smartesBaska = m === undefined ? null : await terminaldekindenBaskaIs(db, m.id, simdi);
  const cihazAdi = m === undefined ? null : await makineninEslemesi(db, m.id);
  if (cihazAdi === null) return { esli: false, cihazAdi, ...BOS, smartesEmirsiz, smartesBaska };
  const ok = await seritOkumasi(db, cihazAdi);
  if (ok === null) return { esli: true, cihazAdi, ...BOS, smartesEmirsiz, smartesBaska };
  const ornek = await sonDurumOrnegi(db, cihazAdi);
  const satirlar = await sonSayacSatirlari(db, cihazAdi, CEVRIM_SATIRI);
  const sonCevrimSn = sonCevrimSaniye(artislar(satirlar.map((s) => ({ ...s, zaman: Date.parse(s.zaman) })), await sayilmayanProgramlar(db)));
  const td = await sayimOkumasi(() => oku(db, cihazAdi, simdi));
  // 4623 A: kaynak ve sahip kuralı terminalin okumasıyla aynı (terminalDurumu); iş yoksa yazılacak ya da sorulacak bir şey yok.
  const tezgahKapali = td?.kaynakReddi != null;
  const eski = eskiMi(ok.okundu, simdi, await aralikSaniye(db));
  // CORE'da durmuş işte de döner: makine verisiyle nedensiz durmuş terminal nedeni şeritten ekler (noteStop); nedenli duruşta terminal sormaz.
  const durus = (ok.durum === 'bekliyor' || ok.durum === 'alarm') && !eski && !tezgahKapali && td !== null && td.is !== null
    ? await durusSuresi(db, cihazAdi, simdi)
    : null;
  const onayAcik = td !== null && td.is !== null && !td.is.durdu && (td.kip === 'onayla' || (td.kip === 'dogrudan' && ONAYA_ACIK.includes(td.bekleme)));
  return {
    esli: true, cihazAdi, durum: ok.durum, program: ok.program, alarm: ok.alarm,
    tezgah: td?.tezgah ?? null, terminal: td?.terminal ?? null, fark: td?.fark ?? null,
    durumSn: ornek !== null && ornek.durum === ok.durum ? saniye(simdi, ornek.zaman) : null,
    okunduSn: saniye(simdi, ok.okundu),
    eski,
    okumaUyarisi: (eski || ok.durum === 'baglanti-yok') && await operatorUyarisiAcik(db, 'tezgah-okuma-yok'),
    sonCevrimSn,
    isEmriId: td?.is?.isEmriId ?? null,
    yazilabilir: onayAcik && !tezgahKapali && (td?.fark ?? 0) > 0,
    // Kapalı kipte tezgâh sayacına güvenilmez: fark yalnız gösterilir.
    dusulebilir: td !== null && td.is !== null && !td.is.durdu && td.kip !== 'kapali' && !tezgahKapali && (td.fark ?? 0) < 0,
    durus: durus === null ? null : { sn: durus.sn, alarmli: ok.durum === 'alarm' || ok.alarm !== null, basladi: durus.basladi },
    smartesEmirsiz, smartesBaska,
  };
}

// Duruş başı örnek terminalin durdur komutuyla aynıdır (son 24 saatin çalışmayan son dizisinin ilk örneği); eşik eşlemenin duruş
// eşiğidir. Eşikten kısa duruşta null (soru yok).
async function durusSuresi(db: Db, cihazAdi: string, simdi: Date): Promise<{ sn: number; basladi: string } | null> {
  const ornekler = await durumOrnekleri(db, [cihazAdi], new Date(simdi.getTime() - 24 * 3_600_000), new Date(simdi.getTime() + 1));
  const bas = durusBasi(ornekler.map((o) => ({ zaman: Date.parse(o.zaman), durum: o.durum })));
  const esik = await durusEsigiDk(db, cihazAdi);
  if (bas === null || esik === null) return null;
  const sn = Math.max(0, Math.floor((simdi.getTime() - bas) / 1000));
  return sn >= esik * 60 ? { sn, basladi: new Date(bas).toISOString() } : null;
}

// Şerit 5 sn'de bir okur: okuma ile yazma arasında makinedeki iş değişirse (409) fark gösterilmez, şerit hata vermez.
async function sayimOkumasi(oku: () => Promise<TerminalDurumCevabi>): Promise<TerminalDurumCevabi | null> {
  try {
    return await oku();
  } catch (e) {
    if (e instanceof UygulamaHatasi && e.kod === 'CAKISMA') return null;
    throw e;
  }
}
