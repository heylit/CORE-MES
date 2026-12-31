import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AramaliSecim, Bant, Dugme, DurumKutusu, Girdi, Pencere, Rozet, Simge, type RozetTonu } from '../../../../ortak/arayuz/index.ts';
import { malzemeBelgeleriOku } from '../../../cizimler/disari.ts';
import { musteriKodu, resimNo, resimRevizyonu } from '../katalog/kategori.ts';
import * as K from '../kurallar/index.ts';
import type { KuralBaglami } from '../kurallar/index.ts';
import { CIZIM_KABULU, cizimTuru, hedefMetni, ortadanKisalt } from '../sihirbaz/cizim-rafi.ts';
import type { KatalogKarti } from '../tipler.ts';
import { MALZEMELER_YENI } from '../veri.ts';
import { dosyaninHedefi, esleyerekEkle, gitti, gonderilir, siraliDosyalar, TUR_SOZU, type DosyaKarti, type EklenenDosya } from './dosya-esleme.ts';
import { dosyalariGonder } from './dosya-gonder.ts';

const DURUM: Readonly<Record<EklenenDosya['durum'], { ad: string; ton: RozetTonu }>> = {
  bekler: { ad: 'Bekliyor', ton: 'pasif' }, gidiyor: { ad: 'Gönderiliyor', ton: 'bilgi' }, yayinda: { ad: 'Yayında', ton: 'tamam' }, taslak: { ad: 'Taslak', ton: 'uyari' }, eski: { ad: 'Yürürlükte değil', ton: 'pasif' }, hata: { ad: 'Gönderilemedi', ton: 'hata' },
};

// Teknik resim no'su olan türler: dosya o numarayla eşlenir ve gider.
export const dosyaAlir = (k: KatalogKarti): boolean => k.kayit.tur === 'mamul' || k.kayit.tur === 'yarimamul';

function dosyaKarti(k: KatalogKarti, b: KuralBaglami): DosyaKarti {
  const durum = K.onayDurum(k.kayit, b);
  return { kimlik: k.kimlik, no: k.no, kod: k.kayit.com.kod ?? '', ad: K.finalAd(k.kayit, b), resimNo: resimNo(k.kayit), rev: resimRevizyonu(k.kayit), yeni: durum === 'taslak' || durum === 'onayda' };
}

// Toplu tablodan açılan kartlara 3B model ve PDF (5550 D2). Dosyalar yalnız bu pencerede durur; "Yükle" denmeden hiçbiri gitmez.
export function DosyaPenceresi({ kartlar, b, kapat }: { kartlar: readonly KatalogKarti[]; b: KuralBaglami; kapat: () => void }) {
  const istemci = useQueryClient();
  const [okuma, okumaYaz] = useState<'okunuyor' | 'tamam' | 'hata'>('okunuyor');
  const [liste, listeYazHam] = useState<readonly EklenenDosya[]>([]);
  const guncel = useRef<readonly EklenenDosya[]>([]);
  const listeYaz = useCallback((f: (l: readonly EklenenDosya[]) => readonly EklenenDosya[]) => { guncel.current = f(guncel.current); listeYazHam(guncel.current); }, []);
  const [suruyor, suruyorYaz] = useState(false);
  const [mesaj, mesajYaz] = useState<string | null>(null);
  const [durduruluyor, durduruluyorYaz] = useState(false);
  const [soruyor, soruyorYaz] = useState(false);
  const [duzenlenen, duzenlenenYaz] = useState<string | null>(null);
  const durdur = useRef(false);
  useEffect(() => { durdur.current = false; return () => { durdur.current = true; }; }, []);

  // Tablo tarayıcıda günlerce durabilir: eşleme, kartın sunucudaki bugünkü resim no'su ve revizyonuyla yapılır.
  const oku = useCallback(async () => {
    okumaYaz('okunuyor');
    try {
      await istemci.refetchQueries({ queryKey: [...MALZEMELER_YENI, 'kartlar'] }, { throwOnError: true });
      okumaYaz('tamam');
    } catch { okumaYaz('hata'); }
  }, [istemci]);
  useEffect(() => { void oku(); }, [oku]);

  const hedefler = useMemo(() => kartlar.map((k) => dosyaKarti(k, b)), [kartlar, b]);
  const kartOf = useMemo(() => new Map(hedefler.map((k) => [k.kimlik, k])), [hedefler]);
  const secenekler = useMemo(() => kartlar.map((k) => ({ deger: k.kimlik, baslik: `${kartOf.get(k.kimlik)!.kod} ${kartOf.get(k.kimlik)!.ad}`, alt: [resimNo(k.kayit), musteriKodu(k.kayit)].filter((x) => x !== null).join(' · ') })), [kartlar, kartOf]);

  const ekle = (dosyalar: readonly File[]) => {
    const yeni = dosyalar.flatMap((dosya) => { const tur = cizimTuru(dosya.name); return tur === null ? [] : [{ anahtar: `${dosya.name}|${String(dosya.size)}|${String(dosya.lastModified)}`, dosya, tur }]; });
    const alinmayan = dosyalar.filter((d) => cizimTuru(d.name) === null).map((d) => d.name);
    mesajYaz(alinmayan.length === 0 ? null : `Yalnız PDF, STEP ve IGES eklenir. Alınmayan ${String(alinmayan.length)} dosya: ${alinmayan.slice(0, 3).join(', ')}${alinmayan.length > 3 ? ' ve ötekiler' : ''}.`);
    listeYaz((l) => esleyerekEkle(l, yeni, hedefler));
  };
  const degistir = (anahtar: string, p: Partial<EklenenDosya>) => { listeYaz((l) => l.map((x) => (x.anahtar === anahtar ? { ...x, ...p } : x))); };
  const kartSec = (x: EklenenDosya, kart: string) => { degistir(x.anahtar, { kart: kart === '' ? null : kart, elle: null, ...(kart === '' ? {} : { neden: null, oneri: null }) }); };

  const hazir = liste.filter(gonderilir).length;
  const dusen = liste.filter((x) => x.durum === 'hata').length;
  const kartsiz = liste.filter((x) => x.kart === null).length;
  const giden = liste.filter(gitti).length;
  const yukle = async () => {
    durdur.current = false;
    mesajYaz(null); duzenlenenYaz(null); durduruluyorYaz(false); suruyorYaz(true);
    const durma = await dosyalariGonder({
      liste: () => guncel.current, yaz: degistir, durdurulduMu: () => durdur.current,
      hedef: (x) => { const k = kartOf.get(x.kart!); return k ? { no: k.no, hedef: dosyaninHedefi(k, x.rev, x.elle), yeniKart: k.yeni } : null; },
    });
    suruyorYaz(false);
    if (durma !== null) mesajYaz(`${durma} Kalan dosyalar gönderilmedi.`);
    void istemci.invalidateQueries({ queryKey: ['belge-merkezi'] });
  };
  const kapatIste = () => { if (suruyor || giden < liste.length) soruyorYaz(true); else kapat(); };

  const ozet = [dusen > 0 && `${String(dusen)} dosya gönderilemedi`, hazir > dusen && `${String(hazir - dusen)} dosya hazır`, kartsiz > 0 && `${String(kartsiz)} dosya kart bekliyor`, giden > 0 && `${String(giden)} dosya gitti`].filter((x) => x !== false).join(', ');
  return (
    <Pencere
      acik kapat={kapatIste} baslik="3B model ve PDF ekle" tur="yan" yaziSorusu={false}
      alt={soruyor
        ? <><span className="tc-mt-dosya-soru" role="alert">{suruyor ? 'Yükleme sürüyor.' : `${String(liste.length - giden)} dosya gönderilmedi.`} Kapatınca kalanlar silinir.</span><Dugme onClick={() => { soruyorYaz(false); }}>Kalsın</Dugme><Dugme tur="tehlike" onClick={kapat}>Kapat</Dugme></>
        : <><Dugme onClick={kapatIste}>Kapat</Dugme>{suruyor
          ? <Dugme disabled={durduruluyor} onClick={() => { durdur.current = true; durduruluyorYaz(true); }}>{durduruluyor ? 'Durduruluyor' : 'Durdur'}</Dugme>
          : <Dugme tur="birincil" simge="upload" disabled={hazir === 0 || okuma !== 'tamam'} onClick={() => { void yukle(); }}>Yükle ({hazir})</Dugme>}</>}
    >
      {okuma === 'okunuyor' && <DurumKutusu durum="yukleniyor" />}
      {okuma === 'hata' && <DurumKutusu durum="hata" mesaj="Kartların bugünkü hâli okunamadı." yenile={() => { void oku(); }} />}
      {okuma === 'tamam' && (
        <div className="tc-mt-dosyalar">
          <label className="tc-mt-birak" onDragOver={(e) => { e.preventDefault(); }} onDrop={(e) => { e.preventDefault(); if (!suruyor) ekle([...e.dataTransfer.files]); }}>
            <Simge ad="upload" /><span>PDF, STEP ve IGES dosyalarını bırak ya da seç</span>
            <small>Dosya, adındaki teknik resim no ile kartına bağlanır. Sayfa yenilenirse yeniden seçilir.</small>
            <input type="file" multiple accept={CIZIM_KABULU} disabled={suruyor} aria-label="PDF, STEP ve IGES dosyalarını seç" onChange={(e) => { ekle([...(e.target.files ?? [])]); e.target.value = ''; }} />
          </label>
          {mesaj !== null && <Bant ton="uyari" rol="status">{mesaj}</Bant>}
          {ozet !== '' && <p className="tc-mt-dosya-ozet" role="status">{ozet}.</p>}
          <ul className="tc-mt-dosya-liste">
            {siraliDosyalar(liste).map((x) => (
              <DosyaSatiri
                key={x.anahtar} x={x} kart={x.kart === null ? null : kartOf.get(x.kart) ?? null} oneri={x.oneri === null ? null : kartOf.get(x.oneri) ?? null} kilitli={suruyor || gitti(x)}
                // Seçili kart başta: uzun listede seçici yalnız ilk 150 satırı çizer.
                secenekler={x.kart === null ? secenekler : [...secenekler.filter((s) => s.deger === x.kart), ...secenekler.filter((s) => s.deger !== x.kart)]}
                sec={(k) => { kartSec(x, k); }} elleYaz={(elle) => { degistir(x.anahtar, { elle }); }} kaldir={() => { listeYaz((l) => l.filter((y) => y.anahtar !== x.anahtar)); }}
                duzenleniyor={duzenlenen === x.anahtar} duzenle={(a) => { duzenlenenYaz(a ? x.anahtar : null); }}
              />
            ))}
          </ul>
        </div>
      )}
    </Pencere>
  );
}

function DosyaSatiri({ x, kart, oneri, kilitli, secenekler, sec, elleYaz, kaldir, duzenleniyor, duzenle }: {
  x: EklenenDosya; kart: DosyaKarti | null; oneri: DosyaKarti | null; kilitli: boolean; secenekler: { deger: string; baslik: string; alt: string }[];
  sec: (kart: string) => void; elleYaz: (elle: EklenenDosya['elle']) => void; kaldir: () => void; duzenleniyor: boolean; duzenle: (acik: boolean) => void;
}) {
  const ad = x.dosya.name;
  // Basılan düğme çizimden kalkınca odak satırda kalır; yoksa klavye pencerenin dışına düşer.
  const satir = useRef<HTMLLIElement>(null);
  const odak = useRef<string | null>(null);
  useEffect(() => {
    if (odak.current === null) return;
    satir.current?.querySelector<HTMLElement>(odak.current)?.focus();
    odak.current = null;
  });
  const tamam = () => { odak.current = '[data-odak="kalem"]'; duzenle(false); };
  const hedef = kart === null ? null : dosyaninHedefi(kart, x.rev, x.elle);
  // Kartta duran dosya "Yükle"den önce görünür: ikinci belge bilmeden açılmasın.
  const kartin = useQuery({ queryKey: ['belge-merkezi', 'toplu-dosya', kart?.no], queryFn: () => malzemeBelgeleriOku(kart!.no), enabled: kart !== null && gonderilir(x), staleTime: 60_000 });
  const dosyasiVar = gonderilir(x) && kartin.data?.belgeler.some((b) => b.tur === x.tur) === true;
  const elle = { resimNo: hedef?.resimNo ?? '', rev: hedef?.rev ?? '' };
  return (
    <li ref={satir} className="tc-mt-dosya" aria-label={ad}>
      <span className="tc-mt-dosya-ad"><Simge ad={x.tur === 'teknik-resim' ? 'ruler' : 'cube'} boyut="k" /><b title={ad}>{ortadanKisalt(ad, 34)}</b></span>
      <div className="tc-mt-dosya-kart">
        {kilitli ? <span>{kart === null ? 'Kart seçilmedi' : `${kart.kod} ${kart.ad}`}</span> : <AramaliSecim etiket={`${ad} kartı`} secenekler={secenekler} deger={x.kart ?? ''} bos="Kart seç" sec={sec} />}
        {hedef !== null && !duzenleniyor && <small className="mono">{hedefMetni(hedef)}</small>}
        {dosyasiVar && <small className="tc-mt-dosya-neden">{`Kartta zaten bir ${TUR_SOZU[x.tur]} var; dosya farklıysa ikinci belge olur.`}</small>}
        {x.kart === null && x.neden !== null && <small className="tc-mt-dosya-neden">{x.neden}{oneri && !kilitli && <button type="button" className="tc-toplu-ekle-bag" onClick={() => { odak.current = '.tc-mt-dosya-kart button'; sec(oneri.kimlik); }}>{`${oneri.kod} kartına bağla`}</button>}</small>}
        {x.ileti !== null && <small className="tc-mt-dosya-neden" role={x.durum === 'hata' ? 'alert' : undefined}>{x.ileti}</small>}
      </div>
      <span className="tc-mt-dosya-durum">
        <Rozet ton={DURUM[x.durum].ton}>{x.durum === 'gidiyor' ? `Gönderiliyor %${String(Math.round(x.oran * 100))}` : DURUM[x.durum].ad}</Rozet>
        {!kilitli && kart !== null && !duzenleniyor && <Dugme simge="edit" aria-label={`${ad} resim no ve revizyonunu düzenle`} data-odak="kalem" onClick={() => { odak.current = '.tc-mt-dosya-duzenle input'; duzenle(true); }} />}
        {!kilitli && <Dugme simge="x" aria-label={`${ad} dosyasını çıkar`} onClick={kaldir} />}
      </span>
      {hedef !== null && duzenleniyor && !kilitli && (
        <div className="tc-mt-dosya-duzenle" onKeyDown={(e) => { if (e.key === 'Enter' && e.target instanceof HTMLInputElement) { e.preventDefault(); tamam(); } }}>
          <Girdi etiket="Teknik resim no" value={elle.resimNo} maxLength={60} onChange={(e) => { elleYaz({ ...(x.elle ?? elle), resimNo: e.target.value }); }} />
          <Girdi etiket="Revizyon" value={x.elle?.rev ?? elle.rev} maxLength={20} onChange={(e) => { elleYaz({ ...(x.elle ?? elle), rev: e.target.value }); }} />
          <Dugme simge="check" onClick={tamam}>Tamam</Dugme>
        </div>
      )}
    </li>
  );
}
