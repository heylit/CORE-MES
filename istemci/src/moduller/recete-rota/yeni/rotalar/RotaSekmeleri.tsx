import { useState, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { EMIR_TURLERI } from '#paylasilan/sozlesme/emir-turleri.ts';
import { ELLE_SECILEN_TURLER, EMIR_TURU_ADLARI, yeniKayitTuruMu } from '#paylasilan/sozlesme/emir-turleri.ts';
import type { UrunRevizyonlariCevabi } from '#paylasilan/sozlesme/rota.ts';
import { api } from '../../../../ortak/veri/api.ts';
import { Dugme, DurumKutusu, IsaretKutusu, Simge } from '../../../../ortak/arayuz/index.ts';
import { RrHatasi } from '../veri.ts';
import { acikRevizyon, yururlukteki } from './kurallar.ts';
import type { RotaEkrani } from './ortak.tsx';
import { YeniRotaFormu, urunRotalariAnahtari, type RotaTanimi } from './YeniRotaFormu.tsx';

const ROTA_ADI_EN_COK = 60;

type EmirTuru = (typeof EMIR_TURLERI)[number];
type Panel = 'yeni' | 'ayar' | null;

export { urunRotalariAnahtari };

export function rotaTurMetni(rota: RotaTanimi, rotalar: readonly RotaTanimi[]): string {
  if (!rota.standart) return rota.emirTurleri.length === 0 ? 'Emir türü bağlı değil' : `Yalnız ${rota.emirTurleri.map((t) => EMIR_TURU_ADLARI[t]).join(', ')} emirleri`;
  return rotalar.some((x) => !x.standart && x.emirTurleri.length > 0) ? 'Seri ve kendi rotası olmayan türler' : 'Bütün türler';
}

// 3411 a: türüyle açılmış rota tek türlüdür ve türü değişmez; 3482-1 b: adı serbesttir, sonradan da değişir. Adla türü ayırt eden bir
// alan yok: tek türlü her Standart dışı rota tür rotası sayılır. 15.11'den kalan türsüz ya da çok türlü rotalarda türler de değişir.
export const turRotasiMi = (rota: RotaTanimi): boolean => !rota.standart && rota.emirTurleri.length === 1;

// satir: sekmeler ve "+ Rota" (3644); ayarAc revizyon çubuğunun "⋯" menüsündedir (3295 a); rotaAdi revizyon satırının başlığıdır.
// yeniAc: satırda ana eylem varken "+ Rota" aynı işi "⋯" menüsünden yapar (4523, satır tek kalsın).
interface Parcalar { satir: ReactNode; ayarAc: (() => void) | null; yeniAc: (() => void) | null; panel: ReactNode; rotaAdi: string | null }
const BOS: Parcalar = { satir: null, ayarAc: null, yeniAc: null, panel: null, rotaAdi: null };

// 3247 a: ürünün rotaları revizyon çubuğunun üstünde sekme olur; altta seçili rotanın revizyonları durur. Parçalar ayrı döner ki
// "Adı ve türleri" onaylı ön izlemedeki gibi revizyon satırında dursun.
export function useRotaSekmeleri(r: RotaEkrani, urunId: string): Parcalar {
  const { duzen, yetki } = r;
  const istemci = useQueryClient();
  const [panel, setPanel] = useState<Panel>(null);
  const [ad, setAd] = useState('');
  const [turler, setTurler] = useState<readonly EmirTuru[]>([]);
  const [hata, setHata] = useState<string | null>(null);
  const [mesgul, setMesgul] = useState(false);
  const sorgu = useQuery({
    queryKey: urunRotalariAnahtari(urunId),
    queryFn: async () => {
      try { return await api.get<UrunRevizyonlariCevabi>(`/rota/urunler/${encodeURIComponent(urunId)}`); } catch (h) { throw new RrHatasi(h); }
    },
  });
  // Liste okunamazsa ekran tek rotalı ürün gibi görünmesin: sekme satırının yerinde hata ve yeniden dene durur. 404 rotasız üründür
  // (sahibi ürünü bulamadı); o zaman bugünkü gibi sekme satırı yoktur.
  if (sorgu.isError && !(sorgu.error instanceof RrHatasi && sorgu.error.durum === 404)) {
    return { ...BOS, satir: <DurumKutusu durum="hata" mesaj={`Ürünün rotaları alınamadı: ${sorgu.error.message}`} yenile={() => { void sorgu.refetch(); }} /> };
  }
  const rotalar = sorgu.data?.rotalar ?? [];
  const standart = rotalar.find((x) => x.standart) ?? null;
  // Tek rota varken ve rota açamayan kullanıcıya sekme satırı gösterilmez: ekran bugünkü gibi kalır.
  if (rotalar.length === 0 || (rotalar.length === 1 && !yetki.rotaTaslakAc)) return BOS;
  const aktifId = duzen.aktifRota(urunId);
  const aktif = rotalar.find((x) => (aktifId === null ? x.standart : String(x.id) === aktifId)) ?? standart;

  const sec = (rota: RotaTanimi) => {
    if (duzen.rotaSec(urunId, rota.standart ? null : String(rota.id))) { setPanel(null); setHata(null); }
  };
  const ac = (p: Panel) => {
    setPanel(panel === p ? null : p);
    setHata(null);
    setAd(p === 'ayar' ? aktif?.ad ?? '' : '');
    setTurler(p === 'ayar' ? aktif?.emirTurleri ?? [] : []);
  };
  const yaz = async (is: () => Promise<UrunRevizyonlariCevabi>): Promise<UrunRevizyonlariCevabi | null> => {
    setMesgul(true);
    setHata(null);
    try {
      const c = await is();
      istemci.setQueryData(urunRotalariAnahtari(urunId), c);
      return c;
    } catch (h) {
      const k = h instanceof RrHatasi ? h : new RrHatasi(h);
      setHata(k.eskiSurum ? 'Rota bu arada başka biri tarafından değiştirildi; güncel hâli yüklendi, yeniden dene.' : k.message);
      if (k.eskiSurum) void sorgu.refetch();
      return null;
    } finally {
      setMesgul(false);
    }
  };
  const ayarKaydet = async () => {
    if (!aktif) return;
    const yol = `/rota/urunler/${encodeURIComponent(urunId)}/rotalar/${String(aktif.id)}`;
    let surum = aktif.surum;
    if (ad.trim() !== aktif.ad) {
      const c = await yaz(() => api.post(`${yol}/ad`, { ad: ad.trim(), surum }));
      if (!c) return;
      surum = c.rotalar.find((x) => x.id === aktif.id)?.surum ?? surum;
    }
    const turDegisti = turler.length !== aktif.emirTurleri.length || turler.some((t) => !aktif.emirTurleri.includes(t));
    if (!aktif.standart && !turRotasiMi(aktif) && yetki.rotaOnayla && turDegisti && !(await yaz(() => api.post(`${yol}/turler`, { emirTurleri: turler, surum })))) return;
    setPanel(null);
  };
  // Başka rotaya bağlı tür bu rotaya işaretlenirse oradan taşınır; kullanıcı kaydetmeden önce görür.
  const tasinanlar = (panel === 'yeni' || (aktif && !aktif.standart))
    ? turler.flatMap((t) => { const o = rotalar.find((x) => (panel === 'yeni' || x.id !== aktif?.id) && x.emirTurleri.includes(t)); return o ? [`${EMIR_TURU_ADLARI[t]} (${o.ad})`] : []; })
    : [];
  // Yeni kayda kapalı tür (Rework) yalnız eskiden bağlıysa görünür; kaldırılabilir.
  const turSecenekleri = ELLE_SECILEN_TURLER.filter((t) => yeniKayitTuruMu(t) || (panel === 'ayar' && aktif?.emirTurleri.includes(t) === true));
  const turSecimi = (
    <>
      <span className="tc-rr1-rv-row" role="group" aria-label="Bu rotayı kullanan emir türleri">
        {turSecenekleri.map((t) => (
          <IsaretKutusu key={t} etiket={EMIR_TURU_ADLARI[t]} checked={turler.includes(t)}
            onChange={(e) => { setTurler(e.target.checked ? [...turler, t] : turler.filter((x) => x !== t)); }} />
        ))}
      </span>
      {tasinanlar.length > 0 && <p className="tc-rr1-ipucu">Kaydedince başka rotadan bu rotaya geçer: {tasinanlar.join(', ')}.</p>}
    </>
  );

  // 4521: satır revizyon satırının içindedir. Tek rotada sekme çizilmez (revizyon seçimi aynı bilgiyi taşır); "+ Rota" kalır (3644).
  const satir = (
    <span className="tc-rr1-rv-list tc-rr1-rotalar" role="group" aria-label="Ürünün rotaları">
      {rotalar.length > 1 && rotalar.map((x) => {
        const revs = duzen.rotaRevleri(urunId, x.standart ? null : String(x.id));
        const y = yururlukteki(revs);
        const acik = acikRevizyon(revs);
        const secili = x.id === aktif?.id;
        const ozet = `${rotaTurMetni(x, rotalar)} · ${y ? `Rev ${y.no} yürürlükte` : 'yürürlükte revizyon yok'}${acik ? ` · ${acik.status === 'onay' ? 'onayda' : 'taslak var'}` : ''}`;
        return (
          <button key={x.id} type="button" className={`tc-rr1-rvtab tc-rr1-rotasekme${secili ? ' tc-rr1-cur' : ''}`} aria-pressed={secili}
            title={ozet} onClick={() => { sec(x); }}>
            <b>{x.ad}</b>
            <small className="tc-rr1-genis-ad">{ozet}</small>
          </button>
        );
      })}
      {yetki.rotaTaslakAc && (
        <button type="button" className="tc-rr1-rvtab tc-rr1-rotasekme tc-rr1-rotayeni" aria-expanded={panel === 'yeni'} onClick={() => { ac('yeni'); }}
          aria-label="Rota" title="Bu ürüne başka emir türü için rota">
          <Simge ad="plus" boyut="k" /><b className="tc-rr1-genis-ad">Rota</b>
        </button>
      )}
    </span>
  );
  const ayarAc = yetki.rotaTaslakAc && aktif ? () => { ac('ayar'); } : null;
  const panelNode = (
    <>
      {panel === 'yeni' && <YeniRotaFormu r={r} urunId={urunId} rotalar={rotalar} kapat={() => { setPanel(null); }} />}
      {panel === 'ayar' && aktif && (
        <div className="tc-rr1-rv-panel">
          <div className="tc-rr1-rv-row">
            <input className="tc-rr1-metin tc-rr1-grow" value={ad} aria-label="Rota adı" maxLength={ROTA_ADI_EN_COK} onChange={(e) => { setAd(e.target.value); }} />
            <Dugme tur="birincil" disabled={mesgul || ad.trim() === ''} onClick={() => { void ayarKaydet(); }}>Kaydet</Dugme>
          </div>
          {aktif.standart ? (
            <p className="tc-rr1-ipucu">Seri rotasına tür bağlanmaz; başka rotaya bağlanmayan her emir türü bu rotayı kullanır. Adı değiştirmezsen "Seri" görünür.</p>
          ) : turRotasiMi(aktif) ? (
            <p className="tc-rr1-ipucu">Emir türü: {rotaTurMetni(aktif, rotalar)}. Tür rotasının türü değişmez; başka tür için yeni rota açılır.</p>
          ) : yetki.rotaOnayla ? turSecimi : (
            <p className="tc-rr1-ipucu">Emir türleri: {rotaTurMetni(aktif, rotalar)}. Türleri rota onaylama yetkisi olan biri değiştirir.</p>
          )}
          {hata && <p className="tc-rr1-hata" role="alert">{hata}</p>}
        </div>
      )}
    </>
  );
  return { satir, ayarAc, yeniAc: yetki.rotaTaslakAc ? () => { ac('yeni'); } : null, panel: panelNode, rotaAdi: aktif?.ad ?? null };
}
