import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import {
  Dugme, DurumKutusu, HucreTablosu, Kart, Simge, useTelefon, type HucreHali, type HucreTabloKolu, type HucreTabloSutunu, type SatirHali, type SatirIstegi, type TabloMesaji, type YazmaOlayi,
} from '../../../../ortak/arayuz/index.ts';
import { yeniIstekKimligi } from '../../../../ortak/veri/istek-kimligi.ts';
import { useOturum } from '../../../../ortak/veri/oturum.ts';
import { useMalzemeResimYetkisi } from '../../../cizimler/disari.ts';
import { gitmeyenMetni, gonderilebilir, useOnayaGonder } from '../katalog/onaya-gonder.ts';
import { katalogaDonuluyor, katalogDurumunuSakla } from '../katalog/donus.ts';
import * as K from '../kurallar/index.ts';
import type { KuralBaglami } from '../kurallar/index.ts';
import { YENI_KOK, type EkranOzellikleri } from '../sekmeler.ts';
import type { KatalogKarti } from '../tipler.ts';
import { butunKartlar, kartGonder, MALZEMELER_YENI, useKartlar } from '../veri.ts';
import { AyniPenceresi } from './AyniPenceresi.tsx';
import { dosyaAlir, DosyaPenceresi } from './DosyaPenceresi.tsx';
import { Denetim, kaydedilirMi } from './denetim.ts';
import { kartlardakiTedarikciler, useFirmaEslesmeleri } from './firma.ts';
import { hammaddeOzeti } from './hammadde.ts';
import { useLogoKodlari } from './logo-kodu.ts';
import { sirayiKaydet } from './kaydet.ts';
import {
  ayniKodlariYaz, bosluEkle, bosSatir, doluMu, logoKoduIsle, sadeKod, kartHazirla, kullanilirMi, olayUygula, oneriler, SATIR_SINIRI, satirTuru, SUTUNLAR, TABLODA_OLMAYAN, tedarikciIsle, TUR_ADI, turBul,
  type Alan, type Sonuc, type SonucTuru, type TopluSatir,
} from './kurallar.ts';
import { useYarimTablo, type SaklamaHali } from './yarim-tablo.ts';
import './toplu.css';

const KAYIT_ZAMAN_ASIMI_MS = 30_000;
const SAKLAMA_SOZU: Readonly<Record<SaklamaHali, string>> = {
  saklanir: 'Yarım tablo bu tarayıcıda saklanır', 'baska-sekme': 'Bu tablo başka sekmede açık; buradaki saklanmaz', saklanamiyor: 'Yarım tablo saklanamıyor; bitirmeden sayfadan çıkma',
};
const BEKLEYEN: ReadonlySet<SonucTuru> = new Set(['eksik', 'hata', 'ayni']);
const SATIR_HALI: Readonly<Partial<Record<SonucTuru, SatirHali['tur']>>> = { hazir: 'iyi', uyari: 'uyari', eksik: 'uyari', ayni: 'hata', hata: 'hata', kayitli: 'bitti' };
const EN: Readonly<Record<Alan, number>> = { tur: 118, metin: 220, kat: 170, cesit: 130, kalite: 100, olcu: 130, durum: 120, birim: 72, ted: 150, erp: 110, resim: 130, rev: 86, musteri: 150, yerli: 90 };
const AD_IPUCU = 'Hammaddeyi aklındaki gibi yaz: 6082 T6 Ø50x3000. Ötekilerde kartın adını yaz.';

export function TopluEkle({ ortam, yetki }: EkranOzellikleri) {
  const oturum = useOturum();
  const kartlar = useKartlar();
  const kisi = useMemo(() => (oturum.data ? { id: oturum.data.id, ad: oturum.data.ad } : null), [oturum.data]);
  const b = K.useKuralBaglami({ ortam, kartlar: kartlar.data, kisi: kisi ?? { id: 0, ad: '' }, birim: 'met', yetki });
  if (kartlar.isError && !kartlar.data) return <DurumKutusu durum="hata" mesaj="Malzeme kartları okunamadı." yenile={() => void kartlar.refetch()} />;
  if (!kartlar.data || kisi === null) return <DurumKutusu durum="yukleniyor" />;
  // Kişi değişince öncekinin tablosu görünmez.
  return <Tablo key={kisi.id} kisiId={kisi.id} kartlar={kartlar.data} b={b} />;
}

function Kontrol({ sonuc, sor }: { sonuc: Sonuc | undefined; sor: () => void }) {
  if (!sonuc || sonuc.tur === 'bos') return null;
  return (
    <span className="tc-mt-kontrol" data-tur={sonuc.tur}>
      <Simge ad={sonuc.tur === 'hazir' || sonuc.tur === 'kayitli' ? 'check' : 'alert'} boyut="k" />
      {sonuc.tur === 'ayni' ? <button type="button" onClick={sor}>{sonuc.kisa}</button> : <span>{sonuc.kisa}</span>}
    </span>
  );
}

function Tablo({ kisiId, kartlar, b }: { kisiId: number; kartlar: readonly KatalogKarti[]; b: KuralBaglami }) {
  const istemci = useQueryClient();
  const yonlendir = useNavigate();
  const telefon = useTelefon();
  const t = useYarimTablo(kisiId);
  const { satirlar } = t;
  const [mesaj, mesajYaz] = useState<TabloMesaji | null>(null);
  const [etkin, etkinYaz] = useState<string | null>(null);
  const [soru, soruYaz] = useState<string | null>(null);
  const [ilerleme, ilerlemeYaz] = useState<{ sira: number; toplam: number } | null>(null);
  const [dosyalar, dosyalarYaz] = useState(false);
  const resimYazar = useMalzemeResimYetkisi().yazar;
  const kol = useRef<HucreTabloKolu>(null);
  const durdur = useRef(false);
  useEffect(() => { durdur.current = false; return () => { durdur.current = true; }; }, []);

  const firmalar = useFirmaEslesmeleri(satirlar.flatMap((s) => (s.kod === undefined && s.h.ted ? [s.h.ted] : [])));
  const denetim = useMemo(() => new Denetim(kartlar.map((k) => k.kayit), b), [kartlar, b]);
  const taban = useMemo(() => denetim.bak(satirlar), [denetim, satirlar]);
  const logo = useLogoKodlari(satirlar.flatMap((s) => (s.kod === undefined && s.h.erp ? [s.h.erp] : [])));
  const sonucOf = (s: TopluSatir): Sonuc => logoKoduIsle(tedarikciIsle(taban.get(s.id)!, s, firmalar.get(s.h.ted?.trim() ?? '')), s, logo.logoda.get(sadeKod(s.h.erp ?? '')));
  const sonuclar = new Map(satirlar.map((s) => [s.id, sonucOf(s)]));
  const tedarikciler = useMemo(() => kartlardakiTedarikciler(kartlar), [kartlar]);

  const hazir = satirlar.filter((s) => kaydedilirMi(s, sonuclar.get(s.id)));
  const bekleyen = satirlar.filter((s) => { const x = sonuclar.get(s.id)!; return BEKLEYEN.has(x.tur) && !kaydedilirMi(s, x); });
  // Her satır tek sayıda: reddedilip yeniden denenebilecek olan "hazır" sayılmaz, bant ile durum satırı aynı sayıları yazar.
  const yeniler = hazir.filter((s) => s.ret === undefined);
  const uyarili = yeniler.filter((s) => sonuclar.get(s.id)!.tur === 'uyari').length;
  const reddedilen = hazir.length - yeniler.length;
  const kalanlar = [
    ...(bekleyen.length > 0 ? [`${String(bekleyen.length)} satır düzeltme bekliyor`] : []), ...(reddedilen > 0 ? [`${String(reddedilen)} satır kaydedilemedi`] : []),
    ...(yeniler.length > 0 ? [`${String(yeniler.length)} satır hazır`] : []),
  ];
  const kayitli = satirlar.filter((s) => s.kod !== undefined);
  const suruyor = ilerleme !== null;
  const acilan = new Set(kayitli.map((s) => s.kart));
  const acilanKartlar = kartlar.filter((k) => acilan.has(k.kimlik));
  const gonderilecek = gonderilebilir(acilanKartlar, b);
  const dosyaKartlari = acilanKartlar.filter(dosyaAlir);
  const bekleyenOnay = acilanKartlar.filter((k) => K.onayDurum(k.kayit, b) === 'onayda').length;
  const onayaGonder = useOnayaGonder(b);

  const kaydet = async () => {
    durdur.current = false;
    mesajYaz(null);
    const gidecek = new Set(hazir.map((s) => s.id));
    // Kimlik istekten önce saklanır: cevap kaybolur ya da sayfa kapanırsa aynı kart yeniden denenir, ikincisi açılmaz.
    t.kayitYaz(t.satirlarim().map((s) => (gidecek.has(s.id) && s.kart === undefined ? { ...s, kart: `t${yeniIstekKimligi()}` } : s)));
    const verilen: string[] = [];
    const girdiler = t.satirlarim().filter((s) => gidecek.has(s.id)).map((s) => {
      const e = firmalar.get(s.h.ted?.trim() ?? '');
      return { id: s.id, kart: s.kart!, kayit: kartHazirla(sonuclar.get(s.id)!, s, e?.durum === 'bulundu' ? e.firma : null, verilen, b) };
    });
    ilerlemeYaz({ sira: 1, toplam: girdiler.length });
    const r = await sirayiKaydet(girdiler, {
      gonder: async (hazirlanan) => {
        const satir = girdiler.find((g) => g.kart === hazirlanan.id)!.id;
        const kayit = ayniKodlariYaz(hazirlanan, sonuclar.get(satir)!.ayniKartlar, t.satirlarim());
        return { kod: (await kartGonder(String(kayit.id), kayit, K.kartOzeti(kayit, b), null, KAYIT_ZAMAN_ASIMI_MS)).stok_kodu };
      },
      oku: async (kimlik) => (await butunKartlar(kisiId)).find((k) => k.kimlik === kimlik)?.kayit ?? null,
      basladi: (i) => { ilerlemeYaz({ sira: i + 1, toplam: girdiler.length }); },
      bitti: (id, x) => {
        t.kayitYaz(t.satirlarim().map((s) => {
          if (s.id !== id) return s;
          const { ret: _ret, ...kalan } = s;
          return x.tur === 'acildi' ? { ...kalan, kod: x.kod } : { ...kalan, ret: x.ileti, ...(x.tur === 'farkli' ? { farkli: true as const } : {}) };
        }));
      },
      durdurulduMu: () => durdur.current,
    });
    // Kart listesi satır başına değil, sonda bir kez yenilenir.
    await istemci.invalidateQueries({ queryKey: [...MALZEMELER_YENI, 'kartlar'] });
    ilerlemeYaz(null);
    if (r.durma !== null) mesajYaz({ tur: 'uyari', metin: `${r.durma} ${String(girdiler.length - r.acilan)} satır kaydedilmedi, tabloda duruyor.` });
  };

  const topluGonder = async () => {
    const { gitmeyen, hata } = await onayaGonder.mutateAsync(gonderilecek);
    const metin = [gitmeyen.length > 0 ? gitmeyenMetni(gitmeyen) : null, hata].filter((x) => x !== null).join(' ');
    mesajYaz(metin === '' ? null : { tur: 'uyari', metin });
  };

  const degistir = (olay: YazmaOlayi) => { t.yaz(olayUygula(satirlar, olay)); };
  const satirIste = (istek: SatirIstegi, ids: string[]) => {
    const secili = new Set(ids);
    const bas = satirlar.findIndex((s) => secili.has(s.id));
    if (bas < 0) return;
    const son = satirlar.findLastIndex((s) => secili.has(s.id));
    if (istek === 'sil') { t.yaz(bosluEkle(satirlar.filter((s) => !secili.has(s.id)))); return; }
    if (istek === 'ekle' || istek === 'cogalt') {
      const yeni = istek === 'ekle' ? [bosSatir()] : satirlar.filter((s) => secili.has(s.id)).map((s) => ({ ...bosSatir(), h: { ...s.h } }));
      const l = [...satirlar.slice(0, son + 1), ...yeni, ...satirlar.slice(son + 1)];
      // Yer, alttaki boş satırlardan açılır; dolu satır itilip düşürülmez.
      while (l.length > SATIR_SINIRI && !doluMu(l.at(-1)!) && l.at(-1)!.kod === undefined) l.pop();
      if (l.length > SATIR_SINIRI) { mesajYaz({ tur: 'uyari', metin: `Tablo en çok ${String(SATIR_SINIRI)} satır alır.` }); return; }
      t.yaz(bosluEkle(l));
      return;
    }
    const yer = istek === 'yukari' ? bas - 1 : son + 1;
    const komsu = satirlar[yer];
    if (!komsu) return;
    const kalan = satirlar.filter((s) => s.id !== komsu.id);
    t.yaz(istek === 'yukari' ? [...kalan.slice(0, son), komsu, ...kalan.slice(son)] : [...kalan.slice(0, bas), komsu, ...kalan.slice(bas)]);
  };

  const git = (s: TopluSatir) => { kol.current?.git(s.id, sonuclar.get(s.id)?.hucre ?? 'metin'); };
  const sonrakiBekleyen = () => {
    const yer = satirlar.findIndex((s) => s.id === etkin);
    const y = bekleyen.find((s) => satirlar.indexOf(s) > yer) ?? bekleyen[0];
    if (y) git(y);
  };
  const kataloga = (durum: 'taslak' | 'onayda' | null) => {
    katalogDurumunuSakla({ ara: '', sec: durum === null ? {} : { onay: [durum] }, sayfa: 1, siralama: null, acilan: '' }, []);
    katalogaDonuluyor();
    void yonlendir(YENI_KOK);
  };
  const kaldir = () => { t.kayitYaz(bosluEkle(satirlar.filter((s) => s.kod === undefined))); };

  const oku = useCallback((s: TopluSatir, sutun: string): string => {
    const x = sonuclar.get(s.id);
    if (sutun === '_kontrol') return x?.kisa ?? '';
    if (sutun === '_ad') return x?.ad ?? '';
    if (sutun === 'tur') return s.h.tur ?? (x?.okunanTur ? TUR_ADI[x.okunanTur] : '');
    return s.h[sutun as Alan] ?? x?.okunan[sutun as Alan] ?? '';
  }, [sonuclar]);
  const hucreHali = (s: TopluSatir, sutun: string): HucreHali | null => {
    const x = sonuclar.get(s.id);
    if (!x || s.kod !== undefined || !(sutun in SUTUNLAR)) return null;
    const alan = sutun as Alan;
    if (x.hucre === alan && x.neden !== '') return { tur: x.tur === 'hata' ? 'hata' : 'eksik', neden: x.neden };
    if (alan === 'metin' && !s.h.metin && hammaddeOzeti(satirTuru(s, x), s.h, x.okunan) !== null) return { tur: 'turetilen', neden: 'Bu satırın hücrelerinden derlendi' };
    if (alan === 'tur' && !s.h.tur && x.okunanTur) return { tur: 'turetilen', neden: 'Malzemeden anlaşıldı' };
    if (s.h[alan] === undefined && x.okunan[alan]) return { tur: 'turetilen', neden: alan === 'birim' || alan === 'durum' ? 'Yazılmadı; malzemeden okunan ya da varsayılan değer' : 'Malzemeden anlaşıldı' };
    return s.h[alan] !== undefined && !kullanilirMi(satirTuru(s, x), alan) ? { tur: 'eksik', neden: `${TUR_ADI[satirTuru(s, x)!]} kartında bu alan yok; yazılan karta geçmez` } : null;
  };

  const kontrol: HucreTabloSutunu<TopluSatir> = { anahtar: '_kontrol', baslik: 'Kontrol', en: 170, kilitli: true, ciz: (s) => <Kontrol sonuc={sonuclar.get(s.id)} sor={() => { soruYaz(s.id); }} /> };
  const alanSutunu = (a: Alan, ek: Partial<HucreTabloSutunu<TopluSatir>> = {}): HucreTabloSutunu<TopluSatir> => ({ ...SUTUNLAR[a], en: EN[a], ...ek });
  const sutunlar = [
    ...(telefon ? [] : [kontrol]), alanSutunu('tur', { serbest: true }), alanSutunu('metin', { sabit: true, serbest: true, ipucu: AD_IPUCU, ciz: (s) => (s.h.metin ? null : hammaddeOzeti(satirTuru(s, sonuclar.get(s.id)), s.h, sonuclar.get(s.id)?.okunan ?? {})) }),
    ...(['kat', 'cesit', 'kalite', 'olcu', 'durum', 'birim'] as const).map((a) => alanSutunu(a, { serbest: true })), { anahtar: '_ad', baslik: 'Oluşacak ad', en: 340, kilitli: true },
    ...(['resim', 'rev', 'musteri', 'yerli', 'ted', 'erp'] as const).map((a) => alanSutunu(a, { serbest: true })),
  ];
  const soruSatiri = satirlar.find((s) => s.id === soru);
  const soruSonucu = soruSatiri ? sonuclar.get(soruSatiri.id) : undefined;
  const otekiAdFarkli = soruSonucu?.adFarkli ? satirlar.filter((s) => { const x = sonuclar.get(s.id)!; return s.id !== soru && x.tur === 'ayni' && x.adFarkli; }) : [];
  const etkinSonuc = etkin === null ? undefined : sonuclar.get(etkin);

  return (
    <Kart>
      <div className="tc-toplu-ekle">
        <div className="tc-mt-bas">
          <button type="button" className="tc-toplu-ekle-bag" onClick={() => { kataloga(null); }}><Simge ad="chev-left" boyut="k" />Malzeme Kataloğu</button>
          <h2>Toplu ekle</h2>
          <span className="tc-toplu-ekle-not" data-uyari={t.hal === 'saklanir' ? undefined : ''}>{SAKLAMA_SOZU[t.hal]}</span>
          {t.hal === 'baska-sekme' && !suruyor && <button type="button" className="tc-toplu-ekle-bag" onClick={t.devral}>Burada sürdür</button>}
          <span className="tc-mt-bosluk" />
          {suruyor && <Dugme onClick={() => { durdur.current = true; }}>Durdur</Dugme>}
          {(hazir.length > 0 || kayitli.length === 0 || suruyor) && (
            <Dugme tur="birincil" simge="check" disabled={hazir.length === 0} yukleniyor={suruyor} onClick={() => { void kaydet(); }}>
              {ilerleme ? `${String(ilerleme.sira)} / ${String(ilerleme.toplam)}` : hazir.length > 0 && hazir.every((s) => s.ret !== undefined) ? `Yeniden dene (${String(hazir.length)})` : `Taslağa kaydet (${String(hazir.length)})`}
            </Dugme>
          )}
        </div>
        {kayitli.length > 0 && !suruyor && (
          <div className="tc-mt-sonuc" role="status">
            <span className="tc-mt-sonuc-soz"><Simge ad="check" /><b>{kayitli.length} malzeme taslağa düştü{bekleyenOnay > 0 && (bekleyenOnay === kayitli.length ? ' ve onaya gönderildi' : `, ${String(bekleyenOnay)} tanesi onayda`)}.</b></span>
            <span>{kalanlar.length === 0 ? 'Bekleyen satır yok.' : `${kalanlar.join(', ')}.`}</span>
            <span className="tc-mt-bosluk" />
            {gonderilecek.length > 0 && <Dugme tur={hazir.length === 0 ? 'birincil' : 'ikincil'} simge="upload" yukleniyor={onayaGonder.isPending} onClick={() => { void topluGonder(); }}>Onaya gönder ({gonderilecek.length})</Dugme>}
            <Dugme simge="list" onClick={() => { kataloga(bekleyenOnay < kayitli.length ? 'taslak' : 'onayda'); }}>Katalogda göster</Dugme>
            {resimYazar && dosyaKartlari.length > 0 && <Dugme simge="upload" onClick={() => { dosyalarYaz(true); }}>3B model ve PDF ekle</Dugme>}
            <Dugme onClick={kaldir}>Tablodan kaldır</Dugme>
          </div>
        )}
        <HucreTablosu<TopluSatir>
          etiket="Toplu malzeme ekleme" satirlar={satirlar} kimlik={(s) => s.id} sutunlar={sutunlar} tumSutunlar={[...sutunlar, ...TABLODA_OLMAYAN]} oku={oku}
          yazabilir={!suruyor} degistir={degistir} satirIste={satirIste} yeniSatirSiniri={SATIR_SINIRI - satirlar.length} kol={kol}
          kapali={(s) => (s.kod === undefined ? null : 'Bu satırın kartı açıldı; değişiklik kartta yapılır.')}
          oneriler={(s, sutun) => {
            const x = sonuclar.get(s.id); const alan = sutun as Alan;
            if (alan === 'ted') { const e = firmalar.get(s.h.ted?.trim() ?? ''); return [...new Set([...(e?.durum === 'yok' ? e.adaylar.map((f) => f.ad) : []), ...tedarikciler])].map((ad) => ({ metin: ad, ad })); }
            return oneriler(satirTuru(s, x), s, alan, b);
          }}
          coz={(_s, sutun, metin) => { const y = sutun === 'tur' ? turBul(metin) : null; return { deger: y === null ? metin : TUR_ADI[y] }; }}
          hucreHali={hucreHali}
          satirHali={(s) => { const x = sonuclar.get(s.id)!; const tur = SATIR_HALI[x.tur]; return tur === undefined ? null : { tur, ...(x.neden === '' ? {} : { neden: x.neden }) }; }}
          ornek={(s, sutun) => {
            if (sutun === 'metin') return s.id === satirlar.find((y) => !doluMu(y) && y.kod === undefined)?.id ? 'Yaz: 6082 T6 Ø50x3000' : null;
            return sutun in SUTUNLAR && doluMu(s) && !kullanilirMi(satirTuru(s, sonuclar.get(s.id)), sutun as Alan) ? '–' : null;
          }}
          geriAl={suruyor ? null : t.geri} yinele={suruyor ? null : t.ileri} mesaj={mesaj} bildir={mesajYaz} etkinDegisti={(id) => { etkinYaz(id); }}
          ozet={<>
            <span><b>{yeniler.length}</b> hazır{uyarili > 0 && `, ${String(uyarili)} uyarılı`}</span>
            {reddedilen > 0 && <span><b>{reddedilen}</b> kaydedilemedi</span>}
            {bekleyen.length > 0 && <button type="button" className="tc-mt-bekleyen" onClick={sonrakiBekleyen}><Simge ad="alert" boyut="k" />{bekleyen.length} satır bekliyor: {bekleyen.length > 1 ? 'sıradakine git' : 'satıra git'}</button>}
            {logo.bakilamadi && <span>Logo'ya bakılamadı</span>}
            {etkinSonuc?.tur === 'ayni' && !suruyor && <button type="button" className="tc-toplu-ekle-bag" onClick={() => { soruYaz(etkin); }}>Çıkar ya da yine de ekle</button>}
          </>}
        />
        {dosyalar && <DosyaPenceresi kartlar={dosyaKartlari} b={b} kapat={() => { dosyalarYaz(false); }} />}
        {soruSatiri && soruSonucu && soruSonucu.ayni.length > 0 && (
          <AyniPenceresi
            sonuc={soruSonucu} kapat={() => { soruYaz(null); }}
            cikar={() => { soruYaz(null); satirIste('sil', [soruSatiri.id]); }}
            oteki={otekiAdFarkli.length}
            yineDeEkle={(gerekce, otekilere) => { soruYaz(null); t.yaz(satirlar.map((s) => { if (s.id !== soruSatiri.id && !(otekilere && otekiAdFarkli.includes(s))) return s; const { ret: _ret, gerekceAd: _ad, ...kalan } = s; return { ...kalan, gerekce, ...(soruSonucu.adFarkli ? { gerekceAd: true as const } : {}) }; })); }}
          />
        )}
      </div>
    </Kart>
  );
}
