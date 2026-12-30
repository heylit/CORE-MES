import { useEffect, useMemo, useState } from 'react';
import { useIsFetching } from '@tanstack/react-query';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { DurumKutusu, Dugme, EksikKaynaklar, gelmeyenKaynaklar, Kart, Menu, useBildirim, type EkranKaynagi } from '../../../../ortak/arayuz/index.ts';
import { useStudyoOzetleri } from '../../studyo/liste.ts';
import { parcaAnahtari, parcaDizini, type ParcaOzeti } from '../kurallar.ts';
import { PpapAcPenceresi } from '../ppap/index.tsx';
import { usePpapListesi } from '../ppap/veri.ts';
import { studyoYolu, type EkranOzellikleri, type KmSayaci } from '../sekmeler.ts';
import { YENI_KAYIT } from '../tipler.ts';
import { acikAsamalar, olaylariKur, olayParcasi } from '../uygunsuzluk/asama.ts';
import { PARCA_KAYNAKLARI, useParcaKaynaklari, useUretilenParcalar } from './kaynak.ts';
import { MalzemeSecici } from './MalzemeSecici.tsx';
import { ParcaListesi, type ParcaSatiri } from './Liste.tsx';
import { ParcaFormu } from './ParcaFormu.tsx';
import { ParcaSayfasi } from './ParcaSayfasi.tsx';
import { balonSayisi, parcaninDosyalari, parcaSekmesiOku, ppapAcikMi, type ParcaSekmesi, type ParcaSuzgeci } from './parca.ts';
import '../uygunsuzluk/uygunsuzluk.css';
import './parcalar.css';

export const ParcalarSayaci: KmSayaci = null;

// Parçalar, resim ve modelleri, PPAP dosyaları ve ölçüm analizi tek listede ve parçanın tek sayfasında (5365). Açık parça ve bölümü adrestedir:
// geri tuşu listeye döner, bağlantı aynı yeri açar.
export function Parcalar({ veri, yetki, gecis, gecisTamam, git }: EkranOzellikleri) {
  const gezin = useNavigate();
  const { bildir } = useBildirim();
  const [adres, adresYaz] = useSearchParams();
  // null: form kapalı; 'yeni': yeni parça; özet: düzenleme.
  const [form, formYaz] = useState<ParcaOzeti | 'yeni' | null>(null);
  const [ppapYeni, ppapYeniYaz] = useState(false);
  const [resimYeni, resimYeniYaz] = useState(false);
  const [yeniDosya, yeniDosyaYaz] = useState<number | null>(null);

  const parcaAc = (parcaNo: string | null, sekme?: ParcaSekmesi, yerine = false) => {
    adresYaz((p) => {
      const y = new URLSearchParams(p);
      if (parcaNo === null) y.delete('parca'); else y.set('parca', parcaNo);
      if (sekme === undefined || sekme === 'olcu') y.delete('sekme'); else y.set('sekme', sekme);
      return y;
    }, { replace: yerine });
  };

  // Başka görünümden "şu parçayı aç" geçişi bir kez işlenir; geri gelişte yinelenmesin diye kabuğa bildirilir.
  useEffect(() => {
    if (!gecis) return;
    if (gecis.ac === YENI_KAYIT && yetki.yaz) {
      if (gecis.on?.tur === 'resim') resimYeniYaz(true); else if (gecis.on?.tur === 'ppap') ppapYeniYaz(true); else formYaz('yeni');
    }
    if (gecis.parca) void gezin({ search: new URLSearchParams({ parca: gecis.parca, ...(gecis.sekme ? { sekme: gecis.sekme } : {}) }).toString() }, { replace: true, state: null });
    else gecisTamam();
  }, [gecis]);

  const uretilen = useUretilenParcalar();
  const ozetler = useStudyoOzetleri();
  const ppap = usePpapListesi();
  const ozetNolari = useMemo(() => (ozetler.data?.parcalar ?? []).map((o) => o.malzemeNo), [ozetler.data]);
  const kartNolari = useMemo(() => [...ozetNolari, ...veri.parca.map((p) => p.malzemeNo)], [ozetNolari, veri.parca]);
  // 592 B2 a: kartı Malzemeler'e bağlı parçanın adı oradandır; bağsız (eski) parçada kayıtlardaki ad kalır.
  const kartlar = useParcaKaynaklari(kartNolari);
  const kartBekleniyor = useIsFetching({ queryKey: PARCA_KAYNAKLARI, predicate: (q) => q.state.status === 'pending' }) > 0;
  const satirlar = useMemo((): ParcaSatiri[] => {
    const uretilenler = uretilen.data?.parcalar ?? [];
    const bilinen = new Set(uretilenler.map((u) => u.malzemeNo));
    // Resmi ya da planı olan her parça listededir, mamul kartı olmasa da.
    const resimliler = ozetNolari.flatMap((no) => { const k = kartlar.get(no); return k && !bilinen.has(no) ? [k] : []; });
    const ozet = new Map((ozetler.data?.parcalar ?? []).map((o) => [o.malzemeNo, o]));
    const acik = new Map<string, number>();
    for (const o of olaylariKur(veri)) { const k = parcaAnahtari(olayParcasi(o).no); if (k && acikAsamalar(o).length > 0) acik.set(k, (acik.get(k) ?? 0) + 1); }
    return parcaDizini(veri, [...uretilenler, ...resimliler]).map((p) => {
      const no = p.meta?.malzemeNo, o = no === undefined ? undefined : ozet.get(no);
      const okunan = no === undefined || ozetler.data !== undefined;
      const dosyalar = parcaninDosyalari(ppap.data?.dosyalar ?? [], p);
      const eski = (step: boolean) => p.cizim.filter((d) => (d.dosyaTip === 'step') === step).length;
      return {
        ...p, ad: (no === undefined ? null : kartlar.get(no)?.ad) || p.ad, acikOlay: acik.get(p.k) ?? 0,
        olcu: okunan ? (o?.balon ?? 0) || balonSayisi(p) : null, resim: okunan ? (o?.resim ?? 0) || eski(false) : null, model: okunan ? (o?.model ?? 0) || eski(true) : null,
        alinmadi: (o?.resim ?? 0) === 0 && (o?.merkezde ?? 0) > 0, numune: okunan ? (o?.numunePlani ?? 0) > 0 : null, ppap: dosyalar.find(ppapAcikMi) ?? dosyalar[0] ?? null,
      };
    });
  }, [veri, uretilen.data, ozetler.data, ozetNolari, kartlar, ppap.data]);
  const kartOf = (p: ParcaOzeti) => (p.meta?.malzemeNo === undefined ? undefined : kartlar.get(p.meta.malzemeNo));

  const kaynaklar: EkranKaynagi<ParcaSuzgeci>[] = [
    { anahtar: 'tumu', ad: 'Malzeme kartları', sorgu: uretilen }, { anahtar: 'olcu', ad: 'Resim ve ölçü sayıları', sorgu: ozetler }, { anahtar: 'ppap', ad: 'PPAP dosyaları', sorgu: ppap },
  ];
  const gelmeyen = gelmeyenKaynaklar(kaynaklar);
  const istenen = adres.get('parca');
  const acik = istenen === null ? undefined : satirlar.find((p) => p.k === parcaAnahtari(istenen));

  // PPAP dosyasını anan bağlantı (`?dosya=`) parçayı bilmez; parça dosyadan bulunur ve sayfası o dosyayla açılır.
  const istenenDosya = Number(adres.get('dosya'));
  useEffect(() => {
    if (!(istenenDosya > 0) || !(ppap.isSuccess || ppap.isError)) return;
    const d = ppap.data?.dosyalar.find((x) => x.id === istenenDosya);
    if (d) yeniDosyaYaz(d.id); else bildir('bilgi', ppap.isError ? 'PPAP dosyaları okunamadı.' : 'Bu kayıt artık yok.');
    adresYaz((p) => {
      const y = new URLSearchParams(p);
      y.delete('dosya');
      if (d?.parcaKodu) { y.set('parca', d.parcaKodu); y.set('sekme', 'ppap'); }
      return y;
    }, { replace: true });
  }, [istenenDosya, ppap.isSuccess, ppap.isError]);

  const pencereler = (
    <>
      {form !== null && (
        <ParcaFormu
          veri={veri} parca={form === 'yeni' ? null : form} kart={form === 'yeni' ? null : kartOf(form) ?? null} rol={yetki.rol}
          kapat={() => { formYaz(null); }} kaydedildi={(parcaNo) => { formYaz(null); parcaAc(parcaNo, undefined, form !== 'yeni'); }}
        />
      )}
      <PpapAcPenceresi acik={ppapYeni} kapat={() => { ppapYeniYaz(false); }} acildi={(id, parcaKodu) => { yeniDosyaYaz(id); if (parcaKodu !== null) parcaAc(parcaKodu, 'ppap'); }} />
      <MalzemeSecici acik={resimYeni} kapat={() => { resimYeniYaz(false); }} sec={(k) => { resimYeniYaz(false); void gezin(studyoYolu(k.malzemeNo)); }} />
    </>
  );

  if (acik) {
    return (
      <div className="tc-km-u tc-km1-parca">
        <ParcaSayfasi
          key={acik.k} parca={acik} veri={veri} yetki={yetki} git={git} dosyalar={parcaninDosyalari(ppap.data?.dosyalar ?? [], acik)} ppapSorgusu={ppap} ilkDosya={yeniDosya}
          sekme={parcaSekmesiOku(adres.get('sekme'))} sekmeYaz={(s) => { parcaAc(acik.no, s, true); }}
          studyo={() => { void gezin(studyoYolu(acik.meta?.malzemeNo)); }} geri={() => { yeniDosyaYaz(null); parcaAc(null); }} duzenle={() => { formYaz(acik); }}
        />
        {pencereler}
      </div>
    );
  }
  // Kartlar gelmeden "yok" denmez; PPAP listesi parça getirmediğinden beklenmez.
  if (istenen !== null && (kartBekleniyor || ozetler.isPending)) return <DurumKutusu durum="yukleniyor" />;

  const ekle = () => { formYaz('yeni'); };
  return (
    <div className="tc-km-u tc-km1-parcalar">
      <Kart baslik="Parçalar" sag={yetki.yaz ? (
        <Menu etiket="Yeni parça, resim ya da PPAP dosyası" metin="Yeni" simge="plus" ogeler={[
          { anahtar: 'ekle', baslik: 'Parça ekle', simge: 'box', sec: ekle },
          { anahtar: 'resim', baslik: 'Resim ya da model yükle', simge: 'upload', sec: () => { resimYeniYaz(true); } },
          { anahtar: 'ppap', baslik: 'PPAP dosyası aç', simge: 'file', sec: () => { ppapYeniYaz(true); } },
        ]} />
      ) : undefined}>
        {istenen !== null && <p className="tc-km1-soluk" role="status">{istenen} numaralı parça bulunamadı.</p>}
        <EksikKaynaklar kaynaklar={kaynaklar} etkisi="Listede parça ya da sayı eksik olabilir." />
        <ParcaListesi satirlar={satirlar} bilinmeyen={gelmeyen} bosEk={yetki.yaz && <Dugme simge="plus" onClick={ekle}>Parça ekle</Dugme>} ac={(p) => { parcaAc(p.no); }} />
      </Kart>
      {pencereler}
    </div>
  );
}
