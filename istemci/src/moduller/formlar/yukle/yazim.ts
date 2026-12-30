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
  const kitleDegisti = degisenler(s).includes('kitle');
  const yeniKitle = kitleDegisti ? kitle(s, o) : { kisitli: a.belge.kisitli, gorenRoller: a.gorenRoller };
  const bilgiYazili = (): boolean => !bilgiVar || (a.belge.numara === deger(s, 'kod') && a.belge.ad === deger(s, 'ad') && a.belge.tur === turAdi(deger(s, 'tur')) && a.belge.bolum === deger(s, 'bolum')
    && a.belge.sistemFormu === (sistemFormu(deger(s, 'sistem'))?.anahtar ?? null) && a.belge.kisitli === yeniKitle.kisitli && a.gorenRoller.length === yeniKitle.gorenRoller.length && yeniKitle.gorenRoller.every((r) => a.gorenRoller.includes(r)));
  const surumYazili = (): boolean => {
    const t = a.belge.acik ?? { revNo: a.belge.revNo, revTarihi: a.belge.revTarihi, neDegisti: g.neDegisti };
    return !surumVar || (t.revNo === g.revNo && t.revTarihi === g.revTarihi && t.neDegisti === g.neDegisti);
  };
  const sonAdimVar = (): boolean => surumVar && x.varis !== null && x.varis !== 'taslak' && a.belge.acik?.durum === 'taslak';
  // Cevabı kaybolan yazma sürümü tam bir ilerletir: istenen kayıttaysa kalan adımdan sürülür, değilse başkası değiştirmiştir.
  const fark = a.belge.surum - (surumler.get(b.id) ?? b.surum);
  if (fark !== 0 && !(bilgiYazili() && surumYazili() && (fark === 1 || !sonAdimVar()))) return { tur: 'olmadi', not: ARADA_DEGISTI, yazilan: 'yazilmadi' };
  const yaz = async (komut: string, govde: object) => {
    a = await api.post<YonetimBelgesiAyrintisi>(`${yol}/${komut}`, { ...govde, surum: a.belge.surum });
    surumler.set(b.id, a.belge.surum);
  };
  if (!bilgiYazili()) {
    await yaz('bilgi', { bilgi: {
      numara: deger(s, 'kod'), ad: deger(s, 'ad'), tur: turAdi(deger(s, 'tur')), bolumId: o.bolumler.find((y) => y.ad === deger(s, 'bolum'))?.id, gizlilik: a.gizlilik, gozdenGecirme: a.belge.gozdenGecirme,
      ...yeniKitle, sistemFormu: sistemFormu(deger(s, 'sistem'))?.anahtar ?? null,
    } });
  }
  const surumId = a.belge.acik?.surumId;
  if (surumId !== undefined && !surumYazili()) await yaz('taslak-kaydet', { surumId, ...g, dosya: null });
  if (surumId !== undefined && sonAdimVar()) {
    if (x.varis === 'onay') await yaz('onaya-gonder', { surumId });
    else await yaz('yururluge-al', { surumId, kagittan: x.varis === 'kagittan' });
  }
  return { tur: 'tamam', not: null, yazilan: x.varis === 'onay' ? 'onayda' : x.varis === 'yururluk' || x.varis === 'kagittan' ? 'yururlukte' : 'degisti' };
}
