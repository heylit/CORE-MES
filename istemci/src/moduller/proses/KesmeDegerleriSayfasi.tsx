import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { KESME_MALZEME_GRUPLARI, type KesmeMalzemeGrubu } from '#paylasilan/sozlesme/proses-kural-sabitleri.ts';
import type { KesmeDegerleriCevabi } from '#paylasilan/sozlesme/proses-kesme.ts';
import { DurumKutusu, Dugme, IsaretKutusu, Kart, Rozet, Sekmeler, Tablo, kayitIziSutunu, useHucreDuzeni, useListeKipi, type Sutun } from '../../ortak/arayuz/index.ts';
import { api } from '../../ortak/veri/api.ts';
import { yeniIstekKimligi } from '../../ortak/veri/istek-kimligi.ts';
import { useYetki } from '../../ortak/veri/yetki.ts';
import { anahtarlar } from './anahtarlar.ts';
import { bosSatir, hucreKapali, hucreYaz, ilerlemeBirimi, KESME_SUTUNLARI, MALZEME_GRUBU_ADI, satirAdi, satirYap, type KesmeSatiri, type KesmeSutunu } from './kesme-degeri.ts';
import { useKesmeTaslaklari } from './kesme-taslak.ts';
import './proses.css';

// Kesme değerleri (4409, CAPP K5): atölyenin kaynağıyla yazdığı tablo, hücrede yazılır. Hazır değer yüklenmez; satır silinmez, pasif yapılır.
export function KesmeDegerleriSayfasi() {
  const yazabilir = useYetki().var('proses.on-rota-yaz');
  const sorgu = useQuery({ queryKey: anahtarlar.kesmeDegerleri(), queryFn: () => api.get<KesmeDegerleriCevabi>('/proses/kesme-degerleri') });
  const kip = useListeKipi();
  const [grup, grupYaz] = useState<KesmeMalzemeGrubu>('P');
  const taslaklar = useKesmeTaslaklari();
  const degerler = sorgu.data?.degerler ?? [];
  const kayitlilar = new Map(degerler.map((d) => { const a = taslaklar.anahtarOku(d.id); return [a, satirYap(d, a)] as const; }));

  // Kaydedilen satır sunucu sırasındaki yerine sıçramaz: yer değiştiren satırda açık hücre kapanır. Sıra, sekme değişince yenilenir.
  const sira = useRef(new Map<string, number>());
  const grupSatirlari = [...[...kayitlilar.values()].map((s) => taslaklar.oku(s.anahtar)?.satir ?? s), ...taslaklar.yeniler].filter((s) => s.malzemeGrubu === grup);
  for (const s of grupSatirlari) if (!sira.current.has(s.anahtar)) sira.current.set(s.anahtar, sira.current.size);
  const satirlar = grupSatirlari.sort((a, b) => sira.current.get(a.anahtar)! - sira.current.get(b.anahtar)!);

  const yaz = (s: KesmeSatiri) => { taslaklar.yaz(s, kayitlilar.get(s.anahtar) ?? null); };
  const duzen = useHucreDuzeni<KesmeSatiri>({
    satirlar, sutunlar: KESME_SUTUNLARI, satirAnahtari: (s) => s.anahtar, yazabilir, etiket: satirAdi, kapali: hucreKapali,
    oku: (s, sutun) => s.hucreler[sutun as KesmeSutunu],
    yaz: (anahtar, sutun, deger) => {
      const s = satirlar.find((x) => x.anahtar === anahtar);
      if (s !== undefined) yaz(hucreYaz(s, sutun as KesmeSutunu, deger));
    },
  });

  // Yeni satır çizildikten sonra ilk hücresi açılır (hücre düzeni satırı ancak listede görünce açar).
  const [acilacak, acilacakYaz] = useState<string | null>(null);
  useEffect(() => {
    if (acilacak !== null && satirlar.some((s) => s.anahtar === acilacak)) { duzen.ac(acilacak, 'takimSinifi'); acilacakYaz(null); }
  }, [acilacak, satirlar, duzen]);
  const ekle = () => {
    const s = bosSatir(`yeni-${yeniIstekKimligi()}`, grup);
    yaz(s);
    acilacakYaz(s.anahtar);
  };

  const durum = (s: KesmeSatiri) => {
    const t = taslaklar.oku(s.anahtar);
    // Kayıtlı satır gönderilirken kutu yerinde kalır; her kayıtta kaybolup odağı düşürmesin.
    if (t === null || (t.gonderiliyor && s.kayit !== null)) {
      return yazabilir
        ? <IsaretKutusu etiket="Aktif" checked={s.aktif} onChange={(e) => { yaz({ ...s, aktif: e.target.checked }); }} />
        : <Rozet ton={s.aktif ? 'tamam' : 'pasif'} gorunum="cizgi">{s.aktif ? 'Aktif' : 'Pasif'}</Rozet>;
    }
    if (t.gonderiliyor) return <Rozet ton="bilgi">Kaydediliyor</Rozet>;
    return (
      <div className="tc-proses-kd-durum">
        <Rozet ton="uyari">Kaydedilmedi</Rozet>
        {Object.keys(t.hatalar).length === 0 && <Dugme simge="rotate" aria-label={`${satirAdi(s)}: yeniden kaydet`} onClick={() => { taslaklar.yenidenGonder(s.anahtar); }} />}
        {/* Basınca açık hücre kapanmaz: kapanırsa sütunlar kayar, düğme basılan yerden çıkar ve tıklama boşa gider. */}
        <Dugme simge="x" aria-label={`${satirAdi(s)}: yazılanı bırak`} onMouseDown={(e) => { e.preventDefault(); }} onClick={() => { duzen.kapat(); taslaklar.vazgec(s.anahtar); }} />
        {t.ret !== null && <p className="tc-proses-form-hata" role="alert">{t.ret}</p>}
      </div>
    );
  };
  const sutunlar: Sutun<KesmeSatiri>[] = [
    ...KESME_SUTUNLARI.map((s): Sutun<KesmeSatiri> => ({
      anahtar: s.anahtar, baslik: s.baslik,
      hucre: (x) => {
        const h = duzen.hucre(x, s, { hata: taslaklar.oku(x.anahtar)?.hatalar[s.anahtar] });
        return s.anahtar === 'ilerleme' ? <div className="tc-proses-kd-birim">{h}<small>{ilerlemeBirimi(x)}</small></div> : h;
      },
    })),
    { anahtar: 'durum', baslik: 'Durum', sabit: 'sag', hucre: durum },
    kayitIziSutunu((s) => s.iz),
  ];

  return (
    <Kart baslik="Kesme değerleri" simge="gauge" {...(yazabilir && sorgu.isSuccess ? { sag: <Dugme tur="birincil" simge="plus" onClick={ekle}>Satır ekle</Dugme> } : {})}>
      {sorgu.isPending ? <DurumKutusu durum="yukleniyor" />
        : sorgu.isError ? <DurumKutusu durum="hata" hata={sorgu.error} yenile={() => { void sorgu.refetch(); }} />
        : (
          <div className="tc-proses tc-proses-kd">
            <Sekmeler etiket="Malzeme grubu" secili={grup} sec={(g) => { duzen.kapat(); sira.current = new Map(); grupYaz(g); }}
              sekmeler={KESME_MALZEME_GRUPLARI.map((g) => ({ anahtar: g, baslik: `${MALZEME_GRUBU_ADI[g]} (${String(degerler.filter((d) => d.malzemeGrubu === g).length)})` }))} />
            <Tablo etiket="Kesme değerleri" kip={kip} sutunlar={sutunlar} satirlar={satirlar} satirAnahtari={(s) => s.anahtar} serit={(s) => (s.aktif ? null : 'pasif')}
              bosMesaj="Bu malzeme grubunda kesme değeri yok. Atölyede denenmiş ya da takım kataloğunda yazan değer, kaynağıyla girilir." />
          </div>
        )}
    </Kart>
  );
}
