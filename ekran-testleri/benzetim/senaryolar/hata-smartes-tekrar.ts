import { ATOLYE_ROLLERI, DEPO, OPERATOR, Durdu, hataKos } from '../hata/atolye.ts';
import type { Atolye, IsEmri } from '../hata/atolye.ts';
import { smartesSaati, smartesTaklidiAc } from '../hata/smartes-taklidi.ts';
import type { Satir, SmartesTaklidi } from '../hata/smartes-taklidi.ts';
import { alan, liste } from './uretim.ts';
import { senaryo } from '../senaryo.ts';
import type { Hesap } from '../../hesaplar.ts';

// Y10 (4861; kart 4277, 4676): SmartES aynı satırı iki kez verir, eski satır sonradan gelir ve sıra ters döner. Beklenen elle hesaptır:
// öğleden sonraki 4 iken 6 olan satır ile geç gelen sabahki 3 toplam 9 eder, 9 x 2,5 kg bir kez düşer; aynı satırların yeniden okunması sayıyı değiştirmez.
const YONETICI: Hesap = 'ornek.yonetici';
const SON = 'Y10: iki kez, geç ve ters sırada gelen satırlar bir kez sayılır';
const OKUMA = 'WorkOrdersStatusList', AKIS = 'is-emri-durumu';
// Sunucu listeleri dakikada bir okur, iş emrini on beş saniyede bir gönderir.
export const BEKLEME = { arakMs: 1000, sureMs: 150_000 };

async function bekle(kosul: () => Promise<boolean>): Promise<boolean> {
  for (const son = Date.now() + BEKLEME.sureMs; Date.now() < son;) {
    if (await kosul()) return true;
    await new Promise((tamam) => { setTimeout(tamam, BEKLEME.arakMs); });
  }
  return kosul();
}

export default senaryo({
  ad: 'hata-smartes-tekrar',
  roller: [...ATOLYE_ROLLERI, YONETICI],
  sonAdim: () => SON,
  async kos(b) {
    const adres = process.env['TMIV2_SMARTES_ADRESI'];
    // Sunucu bu adresi açılışta okur; tanımlı değilse taklide istek gelmez ve akışın sonu "denenmedi" yazılır.
    if (adres === undefined || adres === '') return;
    const taklit = await smartesTaklidiAc(Number(new URL(adres).port));
    try {
      await hataKos(b, (a) => akis(a, taklit));
    } finally {
      const kapat = (anahtar: string, deger: unknown): Promise<unknown> => b.bekle(YONETICI, `${anahtar} eski hâline`, 'POST', `/api/ayarlar/${anahtar}/degistir`, 200, { deger });
      await kapat('smartes.sayim-aktarimi', false);
      await kapat('smartes.baglanti', false);
      await kapat('smartes.gonderim-kipi', 'elle');
      await taklit.kapat();
    }
  },
});

async function akis(a: Atolye, taklit: SmartesTaklidi): Promise<void> {
  const ayar = (anahtar: string, deger: unknown): Promise<unknown> => a.tamam(YONETICI, `${anahtar} ayarı`, 'POST', `/api/ayarlar/${anahtar}/degistir`, { deger });
  // Kullanılmış tezgâhta eski emirlerin adımı bekleyebilir; istasyon SmartES'e geçince o da gider ve cevap yanlış iş emrine verilir.
  const ist = await a.istasyonlar(['torna', 'freze'], { yeni: true });
  const p = await a.parca(ist);
  const kisi = Number(alan(await a.oku(OPERATOR, '/api/oturum'), 'kullanici', 'id'));
  taklit.tablolar.set('OperationList', ['TRN', 'FRZ'].flatMap((t) => ['10', '20'].map((n) => ({ CODE: t + n, NAME: 'BNZ' }))));
  await ayar('smartes.eslenmemis-kisi', kisi);
  // Varsayılan kipte iş emri kişi göndermeden gitmez (5099); burada sınanan kendiliğinden giden akıştır.
  await ayar('smartes.gonderim-kipi', 'otomatik');
  await ayar('smartes.baglanti', true);
  await ayar('smartes.sayim-aktarimi', true);
  const [torna] = ist;
  if (torna === undefined) throw new Error('istasyon yok');
  const [istKodu, makineKodu] = [a.kod('sist'), a.kod('smak')];
  await a.tamam(YONETICI, 'istasyonu SmartES koduna eşle', 'POST', '/api/smartes/eslemeler/ata', { tur: 'istasyon', tmiId: torna.id, smartesKod: istKodu, surum: null });
  await a.tamam(YONETICI, 'tezgâhı SmartES koduna eşle', 'POST', '/api/smartes/eslemeler/ata', { tur: 'makine', tmiId: torna.makineId, smartesKod: makineKodu, surum: null });
  await a.tamam(YONETICI, 'tornanın sayımı SmartES\'ten gelsin', 'POST', '/api/smartes/gecis/degistir', { istasyonId: torna.id, makineId: null, kaynak: 'smartes' });

  const e = await a.emirAc(p, ist, 10);
  await a.malzemeVer(e, await a.malzemeGelsin(p.hammaddeNo, 10));
  const op10 = e.isler[0] as IsEmri;
  let no = '';
  const kosul = async (rol: Hesap, ad: string, beklenen: string, olduMu: () => Promise<boolean>): Promise<void> => {
    if (!(await a.b.adim(rol, ad, async () => ((await bekle(olduMu)) ? { beklenen, gelen: beklenen } : { beklenen, gelen: 'süre doldu', sonuc: 'dustu' as const })))) throw new Durdu(ad);
  };
  await kosul(OPERATOR, 'iş emri SmartES\'e gider', 'gitti', () => {
    no = taklit.cagrilar.find((c) => c.metot.startsWith('WorkOrdersCreateUpdate') && c.alanlar['WorkstationCode'] === istKodu)?.alanlar['WorkOrdersNo'] ?? '';
    return Promise.resolve(no !== '');
  });

  // Okuma, sunucunun akış kaydına yeni satır düşünce bitmiştir; çağrının gelmesi yazımın bittiğini göstermez.
  const sonOkuma = async (): Promise<string> => String(alan(liste(await a.oku(YONETICI, '/api/smartes/yonetim'), 'akislar').find((x) => alan(x, 'anahtar') === AKIS), 'son', 'zaman'));
  const okut = async (ad: string, satirlar: readonly Satir[]): Promise<void> => {
    const once = await sonOkuma();
    taklit.tablolar.set(OKUMA, satirlar);
    await a.tamam(YONETICI, 'üretim sayılarını şimdi oku', 'POST', `/api/smartes/yonetim/akislar/${AKIS}/simdi-oku`);
    await kosul(OPERATOR, ad, 'okundu', async () => (await sonOkuma()) !== once);
  };
  const satir = (id: number, saglam: number, baslangic: number): Satir => ({
    WORKORDER_STATUS_ID: String(op10.id * 10 + id), WORKORDER_NO: no, MACHINE_CODE: makineKodu, OK: String(saglam), START_DATETIME: smartesSaati(new Date(baslangic)), LOG_USER: '1', LOG_USER_NAME: 'BNZ',
  });
  // Aktarım açılmadan başlamış satır sayılmaz ve açılış, okunan ilk satırla damgalanır: sıfır adetli bir satır önce okutulur.
  await okut('ilk satır: aktarım açılır', [satir(0, 0, Date.now() - 5000)]);
  // Adım, SmartES satırının üretim etkinliğiyle (1) CORE'da kendiliğinden başlar; sayım yalnız çalışan adıma yazılır.
  const an = Date.now() + 1000;
  const sabah = satir(1, 3, an), ogle = { ...satir(2, 6, an + 2000), ACTIVITY: '1' };
  // Başlangıcı henüz gelmemiş satırla iş başlatılmaz; okuma o ana denk gelirse iş hiç başlamaz.
  await bekle(() => Promise.resolve(Date.now() > an + 3000));
  await okut('öğleden sonraki satır açılır, iş başlar', [{ ...ogle, OK: '0' }]);
  await kosul(OPERATOR, "iş SmartES'ten başladı", 'çalışıyor', async () => (await a.sayim(e, op10.id)).durum === 'calisiyor');
  await okut('SmartES öğleden sonraki satırı 4 adetle, bir cevapta iki kez verir', [{ ...ogle, OK: '4' }, { ...ogle, OK: '4' }]);
  await okut('sabahki satır sonradan ve iki kez gelir, öteki 6 olur', [sabah, ogle, sabah]);
  await okut('aynı satırlar değişmeden yeniden okunur', [ogle, sabah]);
  // İlk parça kararına kadar sayılan parça sağlama girmez (131 b).
  await a.ilkParca(e, op10);
  const say = async (): Promise<Record<string, number | string | null>> => {
    const d = await a.duran(p.hammaddeNo, `IST-${String(op10.ist.id)}`);
    return { saglam: (await a.sayim(e, op10.id)).saglam, ham: d.ham, islenmis: d.islenmis, eksi: d.eksi };
  };
  await a.sayilar(DEPO, SON, 'elle hesap: 6 + 3 = 9 sayım, 9 x 2,5 kg', { saglam: 9, ham: 1, islenmis: 9, eksi: 0 }, say);
}
