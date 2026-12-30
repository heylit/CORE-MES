import { useState, type ReactNode } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { YonetimBelgesiAyrintisi, YonetimBilgisi, YonetimSurumu } from '#paylasilan/sozlesme/yonetim-belgesi.ts';
import { dosyaAdiniOku } from '#paylasilan/sozlesme/yonetim-belgesi-sabitleri.ts';
import { CokSatir, Dugme, Girdi, KayitHatasi, Pencere } from '../../../ortak/arayuz/index.ts';
import { useAcilisFormu } from '../../../ortak/veri/acilis-kaydi.ts';
import { api, eskiSurumHatasiMi, hataIletisi } from '../../../ortak/veri/api.ts';
import { DosyaHatasi } from '../../../ortak/veri/dosya-aktarimi.ts';
import { yeniIstekKimligi } from '../../../ortak/veri/istek-kimligi.ts';
import { anahtarlar } from '../anahtarlar.ts';
import { siradakiRevNo } from '../gorunum.ts';
import { BOS_BILGI, BilgiAlanlari, tamBilgi, type BilgiTaslagi } from './BilgiAlanlari.tsx';
import { DosyaAlani } from './DosyaAlani.tsx';
import { belgeDosyasiYukle, dosyaReddi } from './dosya-sec.ts';

export const belgeYolu = (id: number): string => `/yonetim-belgeleri/${String(id)}`;

// Yazmanın cevabı belgenin son hâlidir; liste de yenilenir.
export function useBelgeKomutu<G>(yap: (g: G) => Promise<YonetimBelgesiAyrintisi>, sonra: (b: YonetimBelgesiAyrintisi) => void) {
  const istemci = useQueryClient();
  return useMutation({
    mutationFn: yap,
    onSuccess: (b) => {
      istemci.setQueryData(anahtarlar.belge(b.belge.id), b);
      void istemci.invalidateQueries({ queryKey: anahtarlar.belgeler, exact: true });
      sonra(b);
    },
    onError: (h) => { if (eskiSurumHatasiMi(h)) void istemci.invalidateQueries({ queryKey: anahtarlar.belgeler }); },
  });
}
export const komutHatasi = (h: unknown, yazi: string): string => (h instanceof DosyaHatasi ? h.message : hataIletisi(h, yazi));

export function KomutPenceresi({ baslik, dugme, hazir, bekliyor, hata, yenile, gonder, kapat, children }: {
  baslik: string; dugme: string; hazir: boolean; bekliyor: boolean; hata: string | null; yenile?: (() => void) | undefined; gonder: () => void; kapat: () => void; children: ReactNode;
}) {
  return (
    <Pencere acik kapat={kapat} tur="yan" baslik={baslik} alt={<Dugme tur="birincil" simge="check" disabled={!hazir || bekliyor} yukleniyor={bekliyor} onClick={gonder}>{dugme}</Dugme>}>
      <div className="tc-frm-yigin">
        <KayitHatasi ileti={hata} yenile={yenile} />
        {children}
      </div>
    </Pencere>
  );
}

interface SurumTaslagi { revNo: string; revTarihi: string; neDegisti: string }
function SurumAlanlari({ surum, yaz, sonraki }: { surum: SurumTaslagi; yaz: (s: SurumTaslagi) => void; sonraki: boolean }) {
  return (
    <>
      <div className="tc-frm-rev">
        <Girdi etiket="Rev no" maxLength={10} value={surum.revNo} ipucu="Kâğıttaki numara" onChange={(e) => yaz({ ...surum, revNo: e.target.value })} />
        <Girdi etiket="Rev tarihi" type="date" value={surum.revTarihi} onChange={(e) => yaz({ ...surum, revTarihi: e.target.value })} />
      </div>
      {sonraki && <CokSatir etiket="Ne değişti" rows={3} maxLength={500} value={surum.neDegisti} onChange={(e) => yaz({ ...surum, neDegisti: e.target.value })} />}
    </>
  );
}
const alinir = (l: readonly File[]): boolean => l.every((d) => dosyaReddi(d.name, d.size) === null);
// İkisi de yüklenmeden kayıt isteği gitmez: yarım kalan yüklemede sürüm tek dosyayla açılmaz.
async function dosyalariYukle(l: readonly File[]) {
  const y = [];
  for (const d of l) y.push(await belgeDosyasiYukle(d.name, d));
  return y;
}
const surumGovdesi = (s: SurumTaslagi) => ({ revNo: s.revNo, revTarihi: s.revTarihi === '' ? null : s.revTarihi, neDegisti: s.neDegisti });

export function YeniBelge({ bolumId, sonra, kapat }: { bolumId: number | null; sonra: (id: number) => void; kapat: () => void }) {
  const [istekKimligi] = useState(yeniIstekKimligi);
  const [dosyalar, dosyalarYaz] = useState<readonly File[]>([]);
  const [bilgi, bilgiYaz] = useState<BilgiTaslagi>({ ...BOS_BILGI, bolumId });
  const [surum, surumYaz] = useState<SurumTaslagi>({ revNo: '00', revTarihi: '', neDegisti: '' });
  const tam = tamBilgi(bilgi);
  const ac = useBelgeKomutu(async (g: YonetimBilgisi) => {
    const [ilk, es] = await dosyalariYukle(dosyalar);
    return api.post<YonetimBelgesiAyrintisi>('/yonetim-belgeleri', { bilgi: g, ...ilk, es, ...surumGovdesi(surum) }, { istekKimligi });
  }, (b) => sonra(b.belge.id));
  const sec = (l: File[]) => {
    dosyalarYaz(l);
    // Dosya adından okunan yalnız boş alana yazılır; elle yazılan korunur.
    const o = l.map((d) => dosyaAdiniOku(d.name)).find((x) => x !== null) ?? null;
    if (o === null) return;
    bilgiYaz((b) => ({ ...b, numara: b.numara || o.numara, ad: b.ad || o.ad, tur: b.tur ?? o.tur }));
    if (o.revNo !== null) surumYaz((s) => ({ ...s, revNo: o.revNo ?? s.revNo }));
  };
  const hazir = tam !== null && dosyalar.length > 0 && alinir(dosyalar);
  return (
    <KomutPenceresi baslik="Yeni belge" dugme="Taslak ekle" hazir={hazir} bekliyor={ac.isPending} hata={ac.isError ? komutHatasi(ac.error, 'Belge eklenemedi.') : null}
      gonder={() => { if (tam !== null) ac.mutate(tam); }} kapat={kapat}>
      <DosyaAlani zorunlu dosyalar={dosyalar} sec={sec} bos="Word, Excel, PowerPoint ya da PDF. Aynı belgenin PDF'i ile Word'ünü birlikte seçebilirsiniz. Numara ve ad dosya adından okunur." />
      <BilgiAlanlari bilgi={bilgi} yaz={bilgiYaz} />
      <SurumAlanlari surum={surum} yaz={surumYaz} sonraki={false} />
    </KomutPenceresi>
  );
}

interface BelgePenceresi { veri: YonetimBelgesiAyrintisi; kapat: () => void }
const belgeSurumu = (v: YonetimBelgesiAyrintisi) => v.belge.surum;

export function BilgiPenceresi({ veri, kapat }: BelgePenceresi) {
  const { kayit, anahtar, yenile } = useAcilisFormu(veri, { surumu: belgeSurumu });
  return <BilgiFormu key={anahtar} veri={kayit} kapat={kapat} yenile={yenile} />;
}

function BilgiFormu({ veri, kapat, yenile }: BelgePenceresi & { yenile: (() => void) | undefined }) {
  const b = veri.belge;
  const [bilgi, bilgiYaz] = useState<BilgiTaslagi>({
    numara: b.numara, ad: b.ad, tur: b.tur, bolumId: b.bolumId, gizlilik: veri.gizlilik ?? '', kisitli: b.kisitli, gorenRoller: veri.gorenRoller, gozdenGecirme: b.gozdenGecirme, sistemFormu: b.sistemFormu,
  });
  const tam = tamBilgi(bilgi);
  const kaydet = useBelgeKomutu((g: YonetimBilgisi) => api.post<YonetimBelgesiAyrintisi>(`${belgeYolu(b.id)}/bilgi`, { bilgi: g, surum: b.surum }), kapat);
  return (
    <KomutPenceresi baslik="Belge bilgileri" dugme="Kaydet" hazir={tam !== null} bekliyor={kaydet.isPending} hata={kaydet.isError ? komutHatasi(kaydet.error, 'Kaydedilemedi.') : null} yenile={yenile}
      gonder={() => { if (tam !== null) kaydet.mutate(tam); }} kapat={kapat}>
      <BilgiAlanlari bilgi={bilgi} yaz={bilgiYaz} numaraKilitli={b.durum !== 'taslak'} yayimlandi={b.durum !== 'taslak'} />
      {b.durum === 'yayinda' && <p className="tc-frm-soluk">Ad değişikliğini okuyanlar bir sonraki yayımda görür.</p>}
    </KomutPenceresi>
  );
}

// Açık taslak yoksa yeni sürüm ekler, varsa onu düzeltir.
export function SurumPenceresi({ veri, kapat }: BelgePenceresi) {
  const { kayit, anahtar, yenile } = useAcilisFormu(veri, { surumu: belgeSurumu });
  return <SurumFormu key={anahtar} veri={kayit} kapat={kapat} yenile={yenile} />;
}

const duranDosya = (s: YonetimSurumu): string => (s.dosya === null ? 'Dosyası henüz eklenmedi.' : `Dosya: ${[s.dosya.ad, ...(s.es === null ? [] : [s.es.ad])].join(', ')}. Seçmezseniz aynı kalır; PDF yalnız PDF'in, Word ya da Excel yalnız onun yerine geçer.`);

function SurumFormu({ veri, kapat, yenile }: BelgePenceresi & { yenile: (() => void) | undefined }) {
  const [istekKimligi] = useState(yeniIstekKimligi);
  const b = veri.belge;
  const acik = veri.surumler.find((s) => s.id === b.acik?.surumId) ?? null;
  const [dosyalar, dosyalarYaz] = useState<readonly File[]>([]);
  const [surum, surumYaz] = useState<SurumTaslagi>(acik === null
    ? { revNo: siradakiRevNo(b.revNo === null ? [] : [{ revNo: b.revNo }]), revTarihi: '', neDegisti: '' }
    : { revNo: acik.revNo ?? '', revTarihi: acik.revTarihi ?? '', neDegisti: acik.neDegisti ?? '' });
  const kaydet = useBelgeKomutu(async () => {
    const [ilk, es] = await dosyalariYukle(dosyalar);
    return acik === null
      ? api.post<YonetimBelgesiAyrintisi>(`${belgeYolu(b.id)}/surum-ekle`, { ...ilk, es, ...surumGovdesi(surum), surum: b.surum }, { istekKimligi })
      : api.post<YonetimBelgesiAyrintisi>(`${belgeYolu(b.id)}/taslak-kaydet`, { surumId: acik.id, ...surumGovdesi(surum), dosya: ilk ?? null, es, surum: b.surum });
  }, kapat);
  return (
    <KomutPenceresi baslik={acik === null ? 'Yeni sürüm' : 'Taslağı düzenle'} dugme={acik === null ? 'Taslak ekle' : 'Kaydet'} hazir={(acik !== null || dosyalar.length > 0) && alinir(dosyalar)}
      bekliyor={kaydet.isPending} hata={kaydet.isError ? komutHatasi(kaydet.error, 'Kaydedilemedi.') : null} yenile={yenile} gonder={() => kaydet.mutate(undefined)} kapat={kapat}>
      <DosyaAlani zorunlu={acik === null} dosyalar={dosyalar} sec={dosyalarYaz} bos={acik === null ? 'Yeni sürümün dosyası zorunludur: Word, Excel, PowerPoint ya da PDF.' : duranDosya(acik)} />
      <SurumAlanlari surum={surum} yaz={surumYaz} sonraki={b.durum === 'yayinda'} />
    </KomutPenceresi>
  );
}
