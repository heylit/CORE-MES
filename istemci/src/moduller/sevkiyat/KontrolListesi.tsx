import { useState, type FormEvent, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { KONTROL_NOTU_UZUNLUGU } from '#paylasilan/sevk-duragi.ts';
import type { KontrolDoldurma, KontrolKaydi, KontrolMaddeleriCevabi, KontrolMaddesi } from '#paylasilan/sozlesme/sevkiyat-kontrol.ts';
import { CokSatir, Dugme, Pencere, Simge, useBildirim } from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { tarihSaatMetni } from '../../ortak/veri/zaman-metni.ts';
import { anahtarlar } from './anahtarlar.ts';
import { kayittanIsaretler, listeDegistiMi, useKontrolKaydi, type KontrolHedefi } from './kontrol-listesi.ts';
import './sevkiyat.css';

// 4935 (SVK-6 a): kontrol listesinin doldurulduğu form; terminalde, Yüklemede ve kapıdan alımda aynıdır. Eksik listeyle de kaydedilir,
// düğme eksiği söyler. Madde listesi form açıkken değişirse kalan maddelerin işareti korunur.
export function KontrolFormu({ maddeler, isaretliler, not: ilkNot = '', tamMetni, eksikMetni, mesgul, hata, vazgec, kaydet }: {
  maddeler: readonly KontrolMaddesi[]; isaretliler: readonly number[]; not?: string; tamMetni: string; eksikMetni: string; mesgul: boolean; hata: string | null;
  vazgec: () => void; kaydet: (d: KontrolDoldurma) => void;
}) {
  const [isaretli, isaretliYaz] = useState<ReadonlySet<number>>(() => new Set(isaretliler));
  const [not, notYaz] = useState(ilkNot);
  const eksik = maddeler.filter((m) => !isaretli.has(m.id)).length;
  const degistir = (id: number) => isaretliYaz((o) => { const k = new Set(o); if (!k.delete(id)) k.add(id); return k; });
  const gonder = (e: FormEvent) => {
    e.preventDefault();
    if (!mesgul) kaydet({ isaretler: maddeler.map((m) => ({ maddeId: m.id, isaretli: isaretli.has(m.id) })), not: not.trim() || null });
  };
  return (
    <form className="tc-sevkiyat-kl" aria-label="Kontrol listesi" onSubmit={gonder}>
      <ul aria-label="Kontrol maddeleri">
        {maddeler.map((m) => (
          <li key={m.id}><label data-isaretli={isaretli.has(m.id) || undefined}><input type="checkbox" checked={isaretli.has(m.id)} onChange={() => degistir(m.id)} /><span>{m.metin}</span></label></li>
        ))}
      </ul>
      <CokSatir etiket="Not (isteğe bağlı)" rows={2} maxLength={KONTROL_NOTU_UZUNLUGU} value={not} onChange={(e) => notYaz(e.target.value)} />
      <div className="tc-sevkiyat-ty-son">
        {hata ? <p className="tc-sevkiyat-ty-ileti" data-ton="kotu" role="alert"><Simge ad="alert" />{hata}</p> : null}
        <p className="tc-sevkiyat-kl-durum" role="status">{eksik === 0 ? 'Bütün maddeler işaretli.' : `${String(eksik)} madde işaretlenmedi. Kaydederseniz liste eksik görünür.`}</p>
        <div className="tc-sevkiyat-ty-alt">
          <Dugme onClick={vazgec} disabled={mesgul}>Vazgeç</Dugme>
          <Dugme type="submit" tur="birincil" boyut="ana" simge={eksik === 0 ? 'check' : 'flag'} yukleniyor={mesgul}>{eksik === 0 ? tamMetni : eksikMetni}</Dugme>
        </div>
      </div>
    </form>
  );
}

const kayitKunyesi = (k: KontrolKaydi): string => [k.kisiAd, tarihSaatMetni(k.zaman), k.teslimdenSonra ? 'teslimden sonra dolduruldu' : ''].filter(Boolean).join(' · ');
export function KontrolKaydiGoruntusu({ kayit }: { kayit: KontrolKaydi }) {
  return (
    <div className="tc-sevkiyat-kl">
      <p className="tc-sevkiyat-ince">{kayitKunyesi(kayit)}</p>
      <ul aria-label="Kaydedilen maddeler">
        {kayit.maddeler.map((m) => <li key={m.metin} data-eksik={!m.isaretli || undefined}><Simge ad={m.isaretli ? 'check' : 'x'} /><span>{m.metin}{m.isaretli ? '' : ' · işaretlenmedi'}</span></li>)}
      </ul>
      {kayit.not === null ? null : <p className="tc-sevkiyat-kl-not"><b>Not:</b> {kayit.not}</p>}
    </div>
  );
}

// Doldurma ve kaydı görme penceresi. Dolduramayan yalnız kaydı görür.
export function KontrolPenceresi({ baslik, maddeler, hedef, kayit, yazar, kapat }: {
  baslik: string; maddeler: readonly KontrolMaddesi[]; hedef: KontrolHedefi; kayit: KontrolKaydi | null; yazar: boolean; kapat: () => void;
}) {
  const yazim = useKontrolKaydi();
  const { bildir } = useBildirim();
  // Formda kaydın işaretleri dolu gelir; aynı liste iki kez çizilmez.
  const formlu = yazar && maddeler.length > 0;
  const kaydet = (doldurma: KontrolDoldurma) => yazim.mutate({ hedef, doldurma }, { onSuccess: () => { bildir('tamam', 'Kontrol listesi kaydedildi.'); kapat(); } });
  return (
    <Pencere acik tur="yan" kapat={kapat} baslik={`Kontrol listesi · ${baslik}`}>
      {kayit === null ? null : formlu ? <p className="tc-sevkiyat-ince">{`Son kayıt: ${kayitKunyesi(kayit)}`}</p> : <KontrolKaydiGoruntusu kayit={kayit} />}
      {formlu
        ? <KontrolFormu maddeler={maddeler} isaretliler={kayittanIsaretler(maddeler, kayit)} not={kayit?.not ?? ''} tamMetni="Listeyi kaydet" eksikMetni="Eksik listeyi kaydet" mesgul={yazim.isPending}
          hata={yazim.error ? hataIletisi(yazim.error, 'Kontrol listesi kaydedilemedi') : null} vazgec={kapat} kaydet={kaydet} />
        : kayit === null ? <p className="tc-sevkiyat-bos">Kontrol listesi doldurulmadı.</p> : null}
    </Pencere>
  );
}

// Araç planında olmayan kalemin çıkışından önce sorulan liste. Maddeler kalemden ya da çağıranın verdiği okumadan gelir. sor: vazgeçilirse null döner, çıkış yazılmaz. Sorulacak liste yoksa ya da
// okunamadıysa çıkış doğrudan gönderilir: liste malı durdurmaz, eksiği sunucu işaretler.
interface Soru { maddeler: KontrolMaddesi[]; firmaAd: string | null; onceki: KontrolDoldurma | null; hata: string | null; cevapla: (d: KontrolDoldurma | null) => void }
type MaddeKaynagi = number | (() => Promise<KontrolMaddeleriCevabi>);
export function useCikisListesi(): { sor: <T>(kaynak: MaddeKaynagi, gonder: (kontrol?: KontrolDoldurma) => Promise<T | null>) => Promise<T | null>; pencere: ReactNode } {
  const istemci = useQueryClient();
  const [sorular, sorularYaz] = useState<readonly Soru[]>([]);
  const maddeOku = (kaynak: MaddeKaynagi) => (typeof kaynak === 'function' ? kaynak() : istemci.fetchQuery({
    queryKey: [...anahtarlar.kontrolMaddeleri, kaynak], staleTime: 0, retry: false, queryFn: () => api.get<KontrolMaddeleriCevabi>(`/sevkiyat/kontrol-maddeleri?kalemId=${String(kaynak)}`),
  })).catch((): KontrolMaddeleriCevabi => ({ maddeler: [], firmaAd: null }));
  const doldurt = ({ maddeler, firmaAd }: KontrolMaddeleriCevabi, onceki: KontrolDoldurma | null, hata: string | null) => new Promise<KontrolDoldurma | null>((coz) => {
    const soru: Soru = { maddeler, firmaAd, onceki, hata, cevapla: (d) => { sorularYaz((l) => l.filter((s) => s !== soru)); coz(d); } };
    sorularYaz((l) => [...l, soru]);
  });
  const sor = async <T,>(kaynak: MaddeKaynagi, gonder: (kontrol?: KontrolDoldurma) => Promise<T | null>): Promise<T | null> => {
    let onceki: KontrolDoldurma | null = null, hata: string | null = null;
    for (;;) {
      const liste = await maddeOku(kaynak);
      if (liste.maddeler.length === 0) return gonder();
      const doldurma = await doldurt(liste, onceki, hata);
      if (doldurma === null) return null;
      try {
        return await gonder(doldurma);
      } catch (h) {
        if (!listeDegistiMi(h)) throw h;
        onceki = doldurma;
        hata = hataIletisi(h, 'Kontrol listesi değişti');
      }
    }
  };
  const soru = sorular[0];
  const pencere = soru === undefined ? null : (
    <Pencere acik tur="yan" kapat={() => soru.cevapla(null)} baslik={`Kontrol listesi · ${soru.firmaAd ?? 'depodan çıkış'}`}>
      <p className="tc-sevkiyat-ince">Mal çıkmadan önce maddeleri işaretleyin. Vazgeçerseniz çıkış yapılmaz.</p>
      <KontrolFormu maddeler={soru.maddeler} isaretliler={(soru.onceki?.isaretler ?? []).filter((x) => x.isaretli).map((x) => x.maddeId)} not={soru.onceki?.not ?? ''}
        tamMetni="Kaydet, çıkışı yaz" eksikMetni="Eksik listeyle çıkışı yaz" mesgul={false} hata={soru.hata} vazgec={() => soru.cevapla(null)} kaydet={soru.cevapla} />
    </Pencere>
  );
  return { sor, pencere };
}
