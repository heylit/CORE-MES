import { useState, type FormEvent } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import type { OkutarakAlCevabi, OkutarakAlGovdesi, OkutCozCevabi, TeslimCevabi, TeslimKutusuCevabi } from '#paylasilan/sozlesme/stok.ts';
import { Dugme, DurumKutusu, KodOkuyucu, Simge, useOkutmaGecmisi, type KomutIsleyici } from '../../ortak/arayuz/index.ts';
import { api } from '../../ortak/veri/api.ts';
import { yeniIstekKimligi } from '../../ortak/veri/istek-kimligi.ts';
import { birimliMiktar, miktarGirdisi } from './gorunum.ts';
import { TESLIM_KUTUSU } from './is-malzeme-durumu.ts';
import { useAcilanKartBildirimi } from './kart-bildirimi.tsx';
import { useKontrol } from './kontrol.tsx';
import { turSimgesi } from './malzeme-takibi.ts';
import { Adet, durak, Kalem, Kutucuk, kutuyaMiktar, Soz } from './okut-parcalari.tsx';
import type { Okunan } from './OkutmaSonucu.tsx';
import { OkutSecici } from './OkutSecici.tsx';
import { hataMetni, korumaliPost, useStokKomutu } from './ortak.tsx';
import { Yol } from './SikSatir.tsx';
import { useStatuAdi } from './statu.ts';
import { cevaptakiTeslimler, useTeslimEtiketi } from './teslim-etiketi.tsx';

// Kendim alıyorum (soru 96 b, 1916): malzeme başka istasyondaysa alan kişi malzemeyi ve aldığı istasyonun etiketini okutur; kaynak onayı yoktur.
// Telafi: kayıt işaretlidir, kaynak taraf bildirim alır ve süre bitene kadar itiraz eder. Sunucu iki kodu yeniden çözer.
// Tek okuyucu: etiketin malzeme mi yer mi olduğunu sunucu söyler, sıra önemli değildir. Okuma biten okutmadan sonra da açıktır (yanlış etiket
// yenisiyle değişir). Komutlar: Kaydet alır, Geri al son okutulanı siler, Miktar alınan miktarı yazar; bilinmeyen komut `komut`a (panel) gider.
type Ne = Extract<OkutCozCevabi, { tur: 'malzeme' }>;
type Yer = Extract<OkutCozCevabi, { tur: 'yer' }>;
type Satir = OkutarakAlCevabi['satirlar'][number];
const satirAnahtari = (x: Satir): string => [x.partiId, x.statuId, x.uretimEmriId].map(String).join(':');
interface Okutulan<C> { kod: string; c: C }
export function KendimAl({ kutu, istasyonId, baslangic = null, komut: ustKomut }: { kutu: TeslimKutusuCevabi; istasyonId: number | null; baslangic?: Okunan | null; komut?: KomutIsleyici }) {
  const statuAdi = useStatuAdi();
  const [ne, neYaz] = useState<Okutulan<Ne> | null>(() => (baslangic?.cevap.tur === 'malzeme' ? { kod: baslangic.kod, c: baslangic.cevap } : null));
  const [yer, yerYaz] = useState<Okutulan<Yer> | null>(() => (baslangic?.cevap.tur === 'yer' ? { kod: baslangic.kod, c: baslangic.cevap } : null));
  // Kişinin seçtiği lot ve yazdığı miktar o satırındır: liste yenilenince ne lot ne yazılan sayı kendiliğinden değişir.
  const [satir, setSatir] = useState<string | null>(null);
  const [yazilan, setYazilan] = useState<{ satir: string; miktar: string } | null>(null);
  const birak = () => { setSatir(null); setYazilan(null); };
  const setNe = (x: Okutulan<Ne> | null) => { neYaz(x); birak(); };
  const setYer = (x: Okutulan<Yer> | null) => { yerYaz(x); birak(); };
  const [secilen, setSecilen] = useState('');
  const [ileti, setIleti] = useState<string | null>(null);
  const [alinan, setAlinan] = useState<{ ne: string; yer: string } | null>(null);
  const [kimlik, setKimlik] = useState(yeniIstekKimligi);
  const gecmis = useOkutmaGecmisi();
  const { bildir } = gecmis;
  const hazir = ne !== null && yer !== null;
  const onizleme = useQuery({
    queryKey: [...TESLIM_KUTUSU, 'okutarak-al', ne?.kod ?? '', yer?.kod ?? ''],
    queryFn: () => api.get<OkutarakAlCevabi>(`/stok/teslim-kutusu/okutarak-al?${new URLSearchParams({ kod: ne!.kod, yerKodu: yer!.kod })}`),
    enabled: hazir, retry: false,
  });
  const o = hazir ? onizleme.data : undefined;
  const secili = satir === null ? o?.satirlar[0] : o?.satirlar.find((x) => satirAnahtari(x) === satir);
  // Orada duranın tamamı yazılı gelir; azı alınacaksa eksiltilir.
  const miktar = secili === undefined ? '' : yazilan?.satir === satirAnahtari(secili) ? yazilan.miktar : kutuyaMiktar(secili.miktar);
  const setMiktar = (m: string) => { if (secili) { setSatir(satirAnahtari(secili)); setYazilan({ satir: satirAnahtari(secili), miktar: m }); } };
  // Alınan istasyona götürülmez; panelin istasyonu odur ya da seçilmemişse kişi seçer.
  const hedefler = kutu.istasyonlar.filter((i) => i.id !== yer?.c.yer.istasyonId);
  const varsayilan = istasyonId ?? kutu.buradakiIstasyonId ?? (kutu.istasyonlar.length === 1 ? kutu.istasyonlar[0]!.id : null);
  const hedef = hedefler.find((i) => String(i.id) === secilen) ?? hedefler.find((i) => i.id === varsayilan) ?? null;
  const etiketle = useTeslimEtiketi();
  const kartiSoyle = useAcilanKartBildirimi('geliyor');
  const al = useStokKomutu((g: OkutarakAlGovdesi) => korumaliPost<TeslimCevabi>('/stok/teslim-kutusu/okutarak-al', g).then((c) => {
    kartiSoyle(c.acilanKartlar);
    etiketle(cevaptakiTeslimler(c), { on: 'Alındı.' });
    setAlinan({ ne: `${ad}, ${birimliMiktar(g.miktar, o?.malzeme.birim)}`, yer: o?.yer.ad ?? '' });
    return c;
  }), null, () => { setKimlik(yeniIstekKimligi()); setNe(null); setYer(null); });
  const ad = ne === null ? '' : ne.c.malzeme.ad ?? ne.c.malzeme.kod ?? ne.kod;
  const coz = useMutation({
    mutationFn: (kod: string) => api.get<OkutCozCevabi>(`/stok/teslim-kutusu/kod-coz?kod=${encodeURIComponent(kod)}`),
    onError: (e, kod) => { bildir(kod, 'hata', hataMetni(e)); setIleti(hataMetni(e)); },
    onSuccess: (c, kod) => {
      const yanlis = (m: string) => { bildir(kod, 'hata', m); setIleti(m); };
      setIleti(null);
      setAlinan(null);
      if (c.tur === 'malzeme') { bildir(kod, 'tamam', 'Malzeme'); setNe({ kod, c }); return; }
      if (c.tur !== 'yer' || c.yer.istasyonId === null) { yanlis(ne === null ? 'Malzemenin ya da lotun etiketini okutun.' : 'Malzemeyi aldığınız istasyonun etiketini okutun.'); return; }
      if (kutu.istasyonlar.length === 1 && kutu.istasyonlar[0]!.id === c.yer.istasyonId) { yanlis('Bu sizin istasyonunuz. Malzemeyi aldığınız istasyonu okutun.'); return; }
      bildir(kod, 'tamam', 'Aldığınız yer');
      setYer({ kod, c });
    },
  });
  const alinabilir = secili !== undefined && hedef !== null && miktar.trim() !== '';
  const govde = (kaynakKimligi: string): OkutarakAlGovdesi => ({
    kod: ne!.kod, yerKodu: yer!.kod, istasyonId: hedef!.id, partiId: secili!.partiId, statuId: secili!.statuId, miktar: miktarGirdisi(miktar), uretimEmriId: secili!.uretimEmriId, kaynakKimligi,
  });
  const kontrol = useKontrol({ baslik: 'Teslim alıyor musunuz?', dugme: 'Al', isler: !alinabilir || !o ? [] : [{
    anahtar: `k${o.yer.kod}-${String(secili.partiId ?? 0)}-${String(secili.statuId ?? 0)}`, ad, is: null, miktar: birimliMiktar(miktarGirdisi(miktar), o.malzeme.birim), nereden: o.yer.ad, nereye: hedef.ad, imza: secili.miktar,
    yaz: (kaynakKimligi) => al.komut.mutateAsync(govde(kaynakKimligi)),
  }] });
  const komut: KomutIsleyici = (k) => {
    switch (k.ad) {
      case 'KAYDET':
        if (!alinabilir || al.komut.isPending) return { ton: 'uyari', metin: 'Önce malzeme, yer ve miktar' };
        al.komut.mutate(govde(kimlik));
        return { ton: 'tamam', metin: 'Alınıyor' };
      case 'GERI-AL':
        if (yer !== null) { setYer(null); return { ton: 'tamam', metin: 'Yer silindi' }; }
        if (ne !== null) { setNe(null); return { ton: 'tamam', metin: 'Malzeme silindi' }; }
        return { ton: 'uyari', metin: 'Geri alınacak yok' };
      case 'MIKTAR':
        if (!secili) return { ton: 'uyari', metin: 'Önce malzeme ve yer' };
        setMiktar(String(k.miktar)); return { ton: 'tamam', metin: `Miktar ${k.miktar}` };
      case 'ARTI': case 'EKSI': case 'EVET': case 'VAZGEC': case 'MOD': return ustKomut?.(k) ?? null;
    }
  };
  const nerede = ne?.c.digerIstasyonlar?.map((x) => `${x.ad}, ${birimliMiktar(x.miktar, ne.c.malzeme.birim)}`).join(' · ') ?? '';
  const sil = (adi: string, yap: () => void) => <Dugme simge="x" aria-label={`${adi}, çıkar`} title="Çıkar" onClick={yap} />;
  return (
    <div className="tc-okp" role="group" aria-label="Kendim alıyorum">
      <Yol d={[durak('Malzemeyi okut', 'box', ne ? 'bitti' : 'simdi'), durak('Yerini okut', 'makine', yer ? 'bitti' : ne ? 'simdi' : 'bekliyor'), durak(hedef?.ad ?? 'İstasyonunuz', 'pin', hazir ? 'simdi' : 'bekliyor')]} />
      {/* İki etiket de okununca alan kalkar, el okuyucu ve komut kartı dinlenmeyi sürdürür. */}
      {hazir ? <KodOkuyucu alansiz okundu={(k) => coz.mutate(k)} geribildirim={gecmis} komut={komut} />
        : <KodOkuyucu sik kameraYazili={ne === null && yer === null} dokunmatikteOdakYok bekliyor={coz.isPending} okundu={(k) => coz.mutate(k)} geribildirim={gecmis} komut={komut} />}
      {alinan && <Soz simge="check" ton="tamam"><b>Alındı:</b> {alinan.ne}. {alinan.yer} istasyonuna haber gitti.</Soz>}
      {ileti !== null && <Soz simge="alert" ton="hata">{ileti}</Soz>}
      {(ne || yer) && (
        <form className="tc-okp-kart" aria-label="Okutulanlar" onSubmit={(e: FormEvent) => { e.preventDefault(); if (alinabilir) kontrol.sor(); }}>
          {ne && <Kalem simge={turSimgesi(ne.c.malzeme.tur)} ad={ad} alt={!yer && nerede !== '' ? <><Simge ad="makine" boyut="k" /> {nerede}</> : ne.c.parti?.etiket ?? ne.c.malzeme.kod} sag={sil(ad, () => setNe(null))} />}
          {yer && <Kalem simge="makine" ad={yer.c.yer.ad ?? yer.c.yer.kod} alt={o && secili ? `Burada ${birimliMiktar(secili.miktar, o.malzeme.birim)} var` : 'Aldığınız yer'} sag={sil(yer.c.yer.ad ?? yer.c.yer.kod, () => setYer(null))} />}
          {hazir && (onizleme.isPending ? <DurumKutusu durum="yukleniyor" /> : onizleme.isError ? <Soz simge="alert" ton="hata">{hataMetni(onizleme.error)}</Soz>
            : !o || o.satirlar.length === 0 ? <Soz simge="alert" ton="hata">{yer.c.yer.ad ?? yer.c.yer.kod} istasyonunda bu malzemeden serbest yok.</Soz> : (
              <>
                {!secili && <Soz simge="alert" ton="uyari">Seçtiğiniz lot artık orada değil. Başka lot seçin.</Soz>}
                {(o.satirlar.length > 1 || !secili) && (
                  <div className="tc-okp-izgara" data-sutun="2" role="group" aria-label="Hangi lot">
                    {o.satirlar.map((x, i) => <Kutucuk key={`${String(x.partiId)}-${String(x.statuId)}-${String(i)}`} simge="tag" ad={x.partiEtiketi ?? 'Lotsuz'} alt={[birimliMiktar(x.miktar, o.malzeme.birim), statuAdi(x.statuId)].filter(Boolean).join(' · ')} secili={x === secili} tikla={() => { setSatir(satirAnahtari(x)); setYazilan(null); }} />)}
                  </div>
                )}
                {(istasyonId === null || hedef === null || secilen !== '') && (
                  <OkutSecici etiket="Götürdüğünüz istasyon" bos="İstasyon seçin" deger={hedef === null ? '' : String(hedef.id)} sec={setSecilen} secenekler={hedefler.map((i) => ({ deger: String(i.id), baslik: i.ad, alt: i.kod }))} />
                )}
                <div className="tc-okp-son">
                  <Adet etiket="Alınan miktar" deger={miktar} yaz={setMiktar} birim={o.malzeme.birim} enCok={secili ? Number(secili.miktar) : 0} />
                  <Dugme tur="birincil" simge="check" type="submit" yukleniyor={al.komut.isPending} disabled={!alinabilir}>Al</Dugme>
                </div>
                <small><Simge ad="bell" boyut="k" /> {o.yer.ad} istasyonuna haber gider</small>
              </>
            ))}
        </form>
      )}
      {al.onayPenceresi}
      {kontrol.pencere}
    </div>
  );
}
