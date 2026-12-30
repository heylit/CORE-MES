import type { YonetimBelgesiAyrintisi, YonetimKitlesi, YonetimYukleCevabi } from '#paylasilan/sozlesme/yonetim-belgesi.ts';
import { api } from '../../../ortak/veri/api.ts';
import { yeniIstekKimligi } from '../../../ortak/veri/istek-kimligi.ts';
import { belgeDosyasiYukle } from '../belgeler/dosya-sec.ts';
import type { IsSonucu } from '../sirali-is.ts';
import { KITLELER, deger, degisenler, govdeBilgisi, sistemFormu, turAdi, type Alan, type Bolum, type Satir, type Sonuc } from './kurallar.ts';

// Satırın sunucuya yazılması. Her satır ayrı istektir; biri olmazsa ötekiler sürer.
export interface YazimOrtami { bolumler: readonly Bolum[]; gorenRoller: readonly number[] }
export type Yazilan = YonetimYukleCevabi['durum'] | 'degisti';

const kitle = (s: Satir, o: YazimOrtami): YonetimKitlesi => {
  const kisitli = deger(s, 'kitle') === KITLELER[1];
  return { kisitli, gorenRoller: kisitli ? [...o.gorenRoller] : [] };
};

// Cevabı kaybolan istek aynı kimlikle yinelenir: ikinci sürüm açılmaz. İçeriği değişen satır yeni istektir.
const kimlikler = new Map<string, string>();
function kimlik(satir: string, govde: object): string {
  const anahtar = `${satir} ${JSON.stringify(govde)}`;
  const var_ = kimlikler.get(anahtar) ?? yeniIstekKimligi();
  kimlikler.set(anahtar, var_);
  return var_;
}

export async function satirYukle(s: Satir, x: Sonuc, o: YazimOrtami): Promise<IsSonucu & { yazilan: Yazilan }> {
  const b = x.hedef;
  // Bütün dosyalar yüklenmeden kayıt isteği gitmez: PDF ile Word yarım kalmaz.
  const dosyalar = [];
  for (const d of s.dosyalar) dosyalar.push(await belgeDosyasiYukle(d.ad, d.veri));
  const govde = {
    numara: deger(s, 'kod'), ad: b?.ad ?? deger(s, 'ad'), tur: b?.tur ?? turAdi(deger(s, 'tur')), bolumId: b?.bolumId ?? o.bolumler.find((y) => y.ad === deger(s, 'bolum'))?.id,
    ...govdeBilgisi(s), ...(b === null ? kitle(s, o) : { kisitli: false, gorenRoller: [] }), dosyalar, sistemFormu: b === null ? sistemFormu(deger(s, 'sistem'))?.anahtar ?? null : null,
  };
  const c = await api.post<YonetimYukleCevabi>('/yonetim-belgeleri/yukle', govde, { istekKimligi: kimlik(s.id, govde) });
  return { tur: c.durum === 'yazilmadi' ? 'olmadi' : c.durum === 'vardi' ? 'atlandi' : 'tamam', not: c.not, yazilan: c.durum };
}

const SURUM_ALANLARI: readonly Alan[] = ['rev', 'tarih', 'degisen'];
export const ARADA_DEGISTI = 'Bu belge tablo açıkken değişti; belgenin sayfasından bakın.';

// Kütüphanedeki belge: bilgisi, taslağının revizyonu, sonra tamamlanan taslağın yürürlüğü ya da onayı. Adımlar tabloda görülen sürümden başlar.
export async function satirDuzelt(s: Satir, x: Sonuc, o: YazimOrtami, surumler: Map<number, number>): Promise<IsSonucu & { yazilan: Yazilan }> {
  const b = x.hedef;
  if (b === null) throw new Error('Düzeltilen satırın belgesi yok');
  const yol = `/yonetim-belgeleri/${String(b.id)}`;
  let a = await api.get<YonetimBelgesiAyrintisi>(yol);
  const bilgiVar = degisenler(s).some((k) => !SURUM_ALANLARI.includes(k));
  const surumVar = degisenler(s).some((k) => SURUM_ALANLARI.includes(k));
  const g = govdeBilgisi(s);
  const yazildiMi = (): boolean => {
    const t = a.belge.acik ?? { revNo: a.belge.revNo, revTarihi: a.belge.revTarihi };
    return (!bilgiVar || (a.belge.numara === deger(s, 'kod') && a.belge.ad === deger(s, 'ad') && a.belge.tur === turAdi(deger(s, 'tur')) && a.belge.bolum === deger(s, 'bolum') && a.belge.kisitli === (deger(s, 'kitle') === KITLELER[1])
      && a.belge.sistemFormu === (sistemFormu(deger(s, 'sistem'))?.anahtar ?? null))) && (!surumVar || (t.revNo === g.revNo && t.revTarihi === g.revTarihi));
  };
  if (a.belge.surum !== (surumler.get(b.id) ?? b.surum)) {
    // Cevabı kaybolan yazma: istenen zaten kayıttaysa iş bitmiştir.
    return yazildiMi() ? { tur: 'tamam', not: null, yazilan: 'degisti' } : { tur: 'olmadi', not: ARADA_DEGISTI, yazilan: 'yazilmadi' };
  }
  const yaz = async (komut: string, govde: object) => {
    a = await api.post<YonetimBelgesiAyrintisi>(`${yol}/${komut}`, { ...govde, surum: a.belge.surum });
    surumler.set(b.id, a.belge.surum);
  };
  if (bilgiVar) {
    const kitleDegisti = degisenler(s).includes('kitle');
    await yaz('bilgi', { bilgi: {
      numara: deger(s, 'kod'), ad: deger(s, 'ad'), tur: turAdi(deger(s, 'tur')), bolumId: o.bolumler.find((y) => y.ad === deger(s, 'bolum'))?.id, gizlilik: a.gizlilik, gozdenGecirme: a.belge.gozdenGecirme,
      ...(kitleDegisti ? kitle(s, o) : { kisitli: a.belge.kisitli, gorenRoller: a.gorenRoller }), sistemFormu: sistemFormu(deger(s, 'sistem'))?.anahtar ?? null,
    } });
  }
  const surumId = a.belge.acik?.surumId;
  if (surumVar && surumId !== undefined) {
    await yaz('taslak-kaydet', { surumId, ...g, dosya: null });
    if (x.varis === 'onay') await yaz('onaya-gonder', { surumId });
    else if (x.varis === 'yururluk' || x.varis === 'kagittan') await yaz('yururluge-al', { surumId, kagittan: x.varis === 'kagittan' });
  }
  return { tur: 'tamam', not: null, yazilan: x.varis === 'onay' ? 'onayda' : x.varis === 'yururluk' || x.varis === 'kagittan' ? 'yururlukte' : 'degisti' };
}
