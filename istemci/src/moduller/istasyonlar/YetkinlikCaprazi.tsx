import { useMemo, useState, type ReactNode } from 'react';
import type { Istasyon, Makine } from '#paylasilan/sozlesme/istasyonlar.ts';
import { kisaParca, OnayPenceresi, Rozet, useBildirim, useTelefon, type Sutun } from '../../ortak/arayuz/index.ts';
import type { TopluEylem } from '../../ortak/arayuz/Tablo.tsx';
import { AranabilirSecim } from './AranabilirSecim.tsx';
import { duzeyMetni } from './duzey.ts';
import { kisiAnahtari, kisiSatirlari } from './kisiSatirlari.ts';
import { ModulTablosu, useAdresSuzgeci, type TabloCipi } from './ModulTablosu.tsx';
import { istasyonSecenekleri } from './tesis.ts';
import { istasyonBasligi, merkezBasligi } from './tesisSatirlari.ts';
import type { TesisVerisi, TesisYaz, TopluYaz } from './tesisVerisi.ts';
import { TopluPencere } from './TopluPencere.tsx';
import { topluIstasyon, topluMakine, type TopluDegisiklik } from './topluYetkinlik.ts';
import { useHucreYazma } from './useHucreYazma.ts';
import {
  ayrintisi, ISTASYON_SECENEKLERI, istasyondaYetkin, istasyonHucresiKomutu, istasyonHucresiOku, MAKINE_SECENEKLERI, makineHucresiKomutu, makineyeBakar, VAR,
  type YetkinlikKisisi,
} from './yetkinlikHucreleri.ts';

interface Satir extends YetkinlikKisisi { merkez: string }
type Secilen = { idler: readonly number[]; ver: boolean };
const HEPSI = 'hepsi';
// Sunucunun tek istekte kabul ettiği değişiklik sayısı.
const TOPLU_SINIRI = 2000;
const sayimi = (n: number, ad: string) => `${n.toLocaleString('tr-TR')} ${ad}`;

// Düzenlerken de görünen işaret: süresi dolan ya da gözetimle çalışılan yetkinlik geçerliymiş gibi okunmasın.
function isareti(r: Satir, istasyonId: number): { ad: string; ipucu: string; ton: 'hata' | 'uyari' } | null {
  const a = ayrintisi(r.y, istasyonId);
  if (a === undefined || (a.gecerli && !a.gozetimle)) return null;
  return a.gecerli ? { ad: 'göz.', ipucu: duzeyMetni(a), ton: 'uyari' } : { ad: 'doldu', ipucu: `${duzeyMetni(a)}; süresi doldu, iş başlatmaz`, ton: 'hata' };
}
function istasyonHucresi(r: Satir, istasyonId: number) {
  const a = ayrintisi(r.y, istasyonId);
  if (a === undefined) return null;
  const i = isareti(r, istasyonId);
  return <Rozet ton={i?.ton ?? 'tamam'}><span title={i?.ipucu ?? duzeyMetni(a)}>{a.duzey ?? 'Var'}{i && ` ${i.ad}`}</span></Rozet>;
}
const istasyonCsv = (r: Satir, istasyonId: number) => {
  const a = ayrintisi(r.y, istasyonId);
  return a === undefined ? null : `${a.duzey === null ? 'Var' : `Düzey ${String(a.duzey)}`}${a.gozetimle ? ', gözetimle' : ''}${a.gecerli ? '' : ', süresi doldu'}`;
};
// Süresi dolan yetkinlik iş başlatmaz: yetkin sayısına katılmaz, ayrıca yazılır.
const gecerliSayisi = (r: Satir) => (r.y?.ayrintilar ?? []).filter((a) => a.gecerli).length;
const dolanSayisi = (r: Satir) => (r.y?.ayrintilar ?? []).filter((a) => !a.gecerli).length;
const ozet = (gecerli: number, dolan: number, ad: string) => `${String(gecerli)} ${ad}${dolan > 0 ? `, ${String(dolan)} süresi doldu` : ''}`;

// 565 a: kişi ve istasyon (ya da makine) yetkinliği tek tabloda. 563 c: makine yalnız istasyonunda yetkin kişiye verilir.
// 4964: toplu değişiklik önce kaç kişiyi değiştireceğini söyler ve onay ister; son değişiklik "Geri al" ile döner.
export function YetkinlikCaprazi({ tur, v, y, t, yazabilir, merkezSecimi, merkez, sonDegisiklik, excel }: {
  tur: 'istasyon' | 'makine'; v: TesisVerisi; y: TesisYaz; t: TopluYaz; yazabilir: boolean;
  merkezSecimi: ReactNode; merkez: string; sonDegisiklik: (d: TopluDegisiklik | null) => void;
  excel: { anahtar: string; baslik: string; simge: 'file'; sec: () => void };
}) {
  const telefon = useTelefon();
  const { bildir } = useBildirim();
  const [suzgec, suzgecYaz] = useAdresSuzgeci();
  const [secilen, secilenYaz] = useState<Secilen | null>(null);
  const [hedef, hedefYaz] = useState('');
  const [sorulan, sorulanYaz] = useState<TopluDegisiklik | null>(null);
  const istasyonda = tur === 'istasyon';

  const satirlar = useMemo(() => kisiSatirlari(v).filter((r) => r.k.aktif).map((r): Satir => ({ id: r.k.id, ad: r.k.ad, merkez: r.merkez, y: r.yetkinlik?.kayit })), [v]);
  const istasyonlar = useMemo(() => {
    const merkezler = new Map(v.merkezler.filter((m) => m.aktif && (merkez === '' || String(m.id) === merkez)).map((m, sira) => [m.id, sira]));
    return v.istasyonlar.filter((i) => i.aktif && merkezler.has(i.isMerkeziId)).sort((a, b) => (merkezler.get(a.isMerkeziId) ?? 0) - (merkezler.get(b.isMerkeziId) ?? 0));
  }, [v, merkez]);
  const makineler = useMemo(() => istasyonlar.flatMap((i) => v.makineler.filter((m) => m.aktif && m.istasyonId === i.id)), [v, istasyonlar]);
  const istasyonSutunu = useMemo(() => new Map(istasyonlar.map((i) => [`i${String(i.id)}`, i])), [istasyonlar]);
  const makineSutunu = useMemo(() => new Map(makineler.map((m) => [`m${String(m.id)}`, m])), [makineler]);
  const kayitlar = useMemo(() => new Map(satirlar.map((r) => [kisiAnahtari(r.id), r])), [satirlar]);

  const sutunlar = useMemo((): Sutun<Satir>[] => {
    // Yetkinlik sütununun başlığında menü yoktur; dar kalır ki 1280'de on iki istasyon yan yana okunsun. Kod adın altında kendi satırındadır.
    const dar = (anahtar: string, x: Istasyon | Makine, csv: (r: Satir) => string | null, hucre: (r: Satir) => ReactNode): Sutun<Satir> =>
      ({ anahtar, baslik: `${x.ad}\n${x.kod}`, eylem: true, sirala: false, csv, hucre });
    return [
      { anahtar: 'ad', baslik: 'Kişi', kirilmaz: true, sabit: 'sol', hucre: (r) => r.ad },
      ...(istasyonda
        ? [...istasyonSutunu].map(([a, i]) => dar(a, i, (r) => istasyonCsv(r, i.id), (r) => istasyonHucresi(r, i.id)))
        : [...makineSutunu].map(([a, m]) => dar(a, m, (r) => (makineyeBakar(r.y, m.id) ? 'Var' : null), (r) => (makineyeBakar(r.y, m.id) ? <Rozet ton="tamam">Var</Rozet> : null)))),
      ...(istasyonda ? [] : [{ anahtar: 'encok', baslik: 'En çok tezgâh', hucre: (r: Satir) => r.y?.enCok ?? 'Sınırsız' }]),
    ];
  }, [istasyonda, istasyonSutunu, makineSutunu]);
  // Dar başlıkta iş merkezi yazmaz; ipucu onu ve sütunda kaç kişinin yetkin olduğunu söyler.
  const baslikIpuclari = useMemo(() => {
    const merkezler = new Map(v.merkezler.map((m) => [m.id, merkezBasligi(m)]));
    return new Map(istasyonda
      ? [...istasyonSutunu].map(([a, i]) => {
        const l = satirlar.flatMap((r) => ayrintisi(r.y, i.id) ?? []);
        const gecerli = l.filter((x) => x.gecerli).length;
        return [a, `${istasyonBasligi(i)}, ${merkezler.get(i.isMerkeziId) ?? ''}: ${ozet(gecerli, l.length - gecerli, 'yetkin kişi')}`] as const;
      })
      : [...makineSutunu].map(([a, m]) => [a, `${m.kod} ${m.ad}, ${v.istasyonlar.find((i) => i.id === m.istasyonId)?.kod ?? ''}: ${String(satirlar.filter((r) => makineyeBakar(r.y, m.id)).length)} kişi bakar`] as const));
  }, [v, istasyonda, istasyonSutunu, makineSutunu, satirlar]);

  const { yaz, iletiler } = useHucreYazma<Satir>({
    y, kayitlar, adi: (r) => r.ad,
    komut: (r, sutun, deger) => {
      const istasyon = istasyonSutunu.get(sutun);
      if (istasyon) return istasyonHucresiKomutu({ kisi: r, istasyon, makineler: v.makineler, deger, islendi: sonDegisiklik });
      const makine = makineSutunu.get(sutun);
      return makine ? makineHucresiKomutu({ kisi: r, makine, deger, islendi: () => { sonDegisiklik(null); } }) : null;
    },
  });
  const onceIstasyon = (r: Satir, sutun: string) => { const m = makineSutunu.get(sutun); return m !== undefined && !istasyondaYetkin(r.y, m.istasyonId); };
  const ek = (r: Satir, sutun: string) => {
    const i = istasyonSutunu.get(sutun);
    if (i !== undefined) { const x = isareti(r, i.id); return x && <small className="tc-ist-hal" data-ton={x.ton} title={x.ipucu}>{x.ad}</small>; }
    if (!onceIstasyon(r, sutun)) return null;
    const kod = v.istasyonlar.find((x) => x.id === makineSutunu.get(sutun)?.istasyonId)?.kod ?? 'istasyon';
    return <small className="tc-ist-hal" title={`Önce ${kod} istasyonunda yetkinlik verilmeli`}>önce {kod}</small>;
  };

  const eylem = (ver: boolean) => (l: readonly Satir[]) => { hedefYaz(''); secilenYaz({ idler: l.map((r) => r.id), ver }); };
  const eylemler: TopluEylem<Satir>[] = [
    { anahtar: 'ver', baslik: 'Yetkinlik ver', simge: 'check', yap: eylem(true) }, { anahtar: 'kaldir', baslik: 'Yetkinliği kaldır', simge: 'x', ton: 'tehlike', yap: eylem(false) },
  ];
  const secilenler = secilen ? satirlar.filter((r) => secilen.idler.includes(r.id)) : [];
  const degisiklik = (ver: boolean): TopluDegisiklik | null => {
    const yetkinlikler = new Map((v.yetkinlikler ?? []).map((x) => [x.kisiId, x]));
    if (istasyonda) {
      const hepsi = hedef === HEPSI;
      const secilenIstasyonlar = istasyonlar.filter((i) => hepsi || String(i.id) === hedef);
      const tek = secilenIstasyonlar.length === 1 ? secilenIstasyonlar[0] : undefined;
      const tekKisi = hepsi && secilenler.length === 1 ? secilenler[0] : undefined;
      return topluIstasyon({
        konu: tekKisi ? tekKisi.ad : tek ? istasyonBasligi(tek) : `${String(secilenIstasyonlar.length)} istasyon`, satir: tekKisi !== undefined,
        kisiler: secilenler, istasyonlar: secilenIstasyonlar, makineler: v.makineler, yetkinlikler, yetkin: ver,
      });
    }
    const makine = makineler.find((m) => String(m.id) === hedef);
    if (makine === undefined) return null;
    // Makine yetkinliği istasyon yetkinliğine bağlıdır; ötekiler sessizce atlanmaz, soruda yazılır.
    const uygun = secilenler.filter((r) => !ver || istasyondaYetkin(r.y, makine.istasyonId));
    const atlanan = secilenler.filter((r) => !uygun.includes(r));
    const d = topluMakine({ makine, kisiler: uygun, yetkinlikler, yetkin: ver });
    return atlanan.length === 0 ? d : { ...d, etkisi: [...d.etkisi, `Makinenin istasyonunda yetkin olmadığı için atlanan: ${atlanan.map((r) => r.ad).join(', ')}.`] };
  };
  const sor = () => {
    const d = secilen && degisiklik(secilen.ver);
    if (!secilen || !d) return;
    const sayi = (d.govde.degisiklikler?.length ?? 0) + (d.govde.makineler?.length ?? 0);
    if (sayi === 0) {
      const atlandi = d.etkisi.length > 1 && secilen.ver && !istasyonda;
      bildir('bilgi', atlandi ? 'Seçilenler makinenin istasyonunda yetkin değil; önce istasyon yetkinliği verin.' : secilen.ver ? 'Seçilenlere verilecek yeni yetkinlik yok.' : 'Seçilenlerde kaldırılacak yetkinlik yok.');
      return;
    }
    if (sayi > TOPLU_SINIRI) { bildir('bilgi', `Bir seferde en çok ${sayimi(TOPLU_SINIRI, 'yetkinlik')} değişir; iş merkezi ya da daha az kişi seçin.`); return; }
    t.temizle();
    secilenYaz(null);
    sorulanYaz(d);
  };

  const cip = (deger: string, baslik: string, uyar: (r: Satir) => boolean): TabloCipi<Satir> => ({ deger, baslik, uyar, sayi: satirlar.filter(uyar).length });
  return (
    <div className="tc-ist-matris-tablo">
      <ModulTablosu<Satir>
        ad={istasyonda ? 'İstasyon yetkinliği' : 'Makine yetkinliği'} anahtar={`istasyonlar-yetkinlik-${tur}`} satirlar={satirlar} sutunlar={sutunlar} satirAnahtari={(r) => kisiAnahtari(r.id)} yerTutucu="Kişi"
        sol={merkezSecimi} cip={suzgec} cipDegistir={suzgecYaz} iletiler={iletiler} baslikIpuclari={baslikIpuclari} bosMesaj="Kişi yok."
        cipler={[cip('', 'Hepsi', () => true), cip('yetkinliksiz', 'Yetkinliği yok', (r) => (r.y?.ayrintilar.length ?? 0) === 0), cip('dolan', 'Süresi dolan', (r) => dolanSayisi(r) > 0)]}
        gruplar={[{ anahtar: 'merkez', baslik: 'Kişinin iş merkezi', yol: (r) => [r.merkez] }]}
        secenekler={yazabilir ? () => [excel] : undefined} eylemler={yazabilir ? eylemler : []}
        duzenle={yazabilir ? {
          sutunlar: sutunlar.filter((s) => istasyonSutunu.has(s.anahtar) || makineSutunu.has(s.anahtar)).map((s) => ({ anahtar: s.anahtar, baslik: s.baslik.replace('\n', ' '), tur: 'secim', acilir: true, secenekler: istasyonda ? ISTASYON_SECENEKLERI : MAKINE_SECENEKLERI })),
          oku: (r, sutun) => { const i = istasyonSutunu.get(sutun); return i ? istasyonHucresiOku(r.y, i.id) : makineyeBakar(r.y, Number(sutun.slice(1))) ? VAR : ''; },
          yaz: (r, sutun, deger, gorulen) => { yaz({ k: kisiAnahtari(r.id), sutun, deger, gorulen }); }, etiket: (r) => r.ad, ek,
          kapali: (r, sutun) => onceIstasyon(r, sutun) && !makineyeBakar(r.y, Number(sutun.slice(1))), hata: (r, sutun) => y.hatalar[`${kisiAnahtari(r.id)}:${sutun}`],
        } : undefined}
        kisa={(r) => ({ baslik: kisaParca(r.ad, 'ad'), alt: [kisaParca(r.merkez)],
          satirlar: [[kisaParca(istasyonda ? ozet(gecerliSayisi(r), dolanSayisi(r), 'istasyonda yetkin') : `${String(r.y?.makineIdleri.length ?? 0)} makineye bakar`)]] })}
      />
      {telefon && <p className="tc-ist-ipucu">Telefonda kişi başına kısa kayıt gelir; {istasyonda ? 'istasyonlar' : 'makineler'} "Ayrıntı" ile açılır.</p>}
      {secilen && (
        <TopluPencere baslik={`${sayimi(secilenler.length, 'kişi')}: ${secilen.ver ? 'yetkinlik ver' : 'yetkinliği kaldır'}`} onay="Devam" kapali={hedef === ''} mesgul={false} ret={null} uygula={sor} kapat={() => { secilenYaz(null); }}>
          <p>{secilenler.map((r) => r.ad).join(', ')}</p>
          <AranabilirSecim etiket={istasyonda ? 'İstasyon' : 'Makine'} tur={`toplu-${tur}`} deger={hedef} yerTutucu={istasyonda ? 'İstasyon seçin' : 'Makine seçin'} sec={hedefYaz}
            secenekler={istasyonda
              ? [{ deger: HEPSI, baslik: `Görünen bütün istasyonlar (${String(istasyonlar.length)})` }, ...istasyonSecenekleri(v.merkezler, v.istasyonlar.filter((i) => istasyonSutunu.has(`i${String(i.id)}`)))]
              : makineler.map((m) => ({ deger: String(m.id), baslik: `${m.kod} ${m.ad}`, grup: v.istasyonlar.find((i) => i.id === m.istasyonId)?.kod ?? '' }))} />
        </TopluPencere>
      )}
      {/* Cevap gelene kadar açık kalır: arada hücre yazılırsa geri alma onu ezerdi. */}
      <OnayPenceresi acik={sorulan !== null} baslik={sorulan?.soru ?? ''} onayMetni={sorulan?.onay ?? ''} yukleniyor={t.mesgul} vazgec={() => { t.temizle(); sorulanYaz(null); }}
        onayla={() => { if (sorulan) t.gonder({ yol: '/kisi-yetkinlikleri/toplu', govde: sorulan.govde, tamam: () => { sorulanYaz(null); sonDegisiklik(sorulan); } }); }}>
        <div className="tc-ist-bolum">
          <p>{sorulan?.kimler}</p>
          {sorulan?.etkisi.map((e) => <p key={e}>{e}</p>)}
          {sorulan && t.ret && <p className="tc-ist-hata" role="alert">{t.ret.ileti} Hiçbir kayıt değişmedi.</p>}
        </div>
      </OnayPenceresi>
    </div>
  );
}
