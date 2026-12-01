import { useMemo, useState } from 'react';
import type { SurelerCevabi } from '#paylasilan/sozlesme/rota.ts';
import { DurumKutusu, Dugme, Rozet, Sayfalama, Tablo, useBildirim, useIzgaraListesi, useTelefon, type Sutun, type TabloGrupSecenegi } from '../../../../ortak/arayuz/index.ts';
import { sayi, YOK } from '../bicim.ts';
import type { EkranOzellikleri } from '../sekmeler.ts';
import { useSurelerListesi } from '../veri.ts';
import {
  AZ_OLCUM, karsilastirmaTeorigi, ondalik, oranMetni, planTeoriktenFarkli, sapiyor, sapmaMetni, sapmaYuzdesi, SAPMA_ESIGI_YUZDE, sayiGirdisi,
  sureSuzgecindenGecer, virgullu, type SureSuzgeci,
} from './kurallar.ts';
import { SatirGirdisi, useR2Komutu } from './parcalar.tsx';

// Süreler (envanter 2.5): her ürünün yürürlükteki rotasının adımları; teorik süre, bekleyen ölçüm ve planın kullandığı süre rota
// modülünün süre görünümündendir (169 c, 171 a). Elle giriş ölçüm yazar, kabul ölçümü ürünün rota taslağına teorik süre olarak
// yazar; ikisi de rota.sure-kabul ister. Plan tabanı yalnız gösterilir (Soru 468/4, öneri a): plan teorik süreyi kullanır.
// 4097: liste ortak veri ızgarasıdır (useIzgaraListesi): her satır bir rota adımıdır; sütun sırası, genişliği, gizleme, sütun süzgeci,
// sıralama, CSV ve ürüne göre gruplama Tablo'nundur. Sayfalama ürün başınadır (süreler revizyon başına okunur); sütun süzgeci ve
// sıralama o sayfadaki adımlara uygulanır.
type SureAdimi = SurelerCevabi['adimlar'][number];
interface SureSatiri {
  urunId: string; kod: string; ad: string; revNo: string | null; makineId: number | null; adim: SureAdimi;
}

// Eski ekrandaki gibi kaynak istasyonuyla yazılır: istasyon kodu, altında istasyon adı ve makine kodu; istasyonu olmayan kaynak kendi kodu ve adıyla.
function kaynakParcalari(a: SureAdimi): [string, string | null] | null {
  if (a.fason) return ['Fason', null];
  const k = a.kaynak;
  if (k === null || k.id === null) return null;
  const ist = k.istasyon;
  if (ist === null || (k.tur === 'istasyon' && ist.id === k.id)) return k.kod !== null ? [k.kod, k.ad] : [k.ad, null];
  return [ist.kod, k.tur === 'makine' && k.kod !== null ? `${ist.ad} · ${k.kod}` : `${ist.ad} · ${k.ad}`];
}
// Hazırlık süresi rotadaki hazırlık ile ayarın toplamıdır (ayarSuresiDk, 1310 a); başlık bunu söyler (RR-9), adım panelindeki tek başına
// "Hazırlık" alanıyla karışmasın.
const TURLER = [['hazirlik', 'Hazırlık + ayar'], ['islem', 'İşlem'], ['degisim', 'Değişim']] as const;
type Tur = (typeof TURLER)[number][0];
// 4097 Arayüz bakışı: sütunlar tür çifti olarak (teorik, gerçek) ve işlem önde dizilir ki asıl iş olan gerçekleşen işlem girdisi 1280'de
// kaydırmadan görünsün; başlıklar kısadır (birim dakikadır, sayaç satırı söyler).
const SUTUN_TURLERI: ReadonlyArray<[Tur, string, string]> = [['islem', 'İşlem', 'işlem'], ['hazirlik', 'Hazırlık + ayar', 'hazırlık+ayar'], ['degisim', 'Değişim', 'değişim']];
const KAYNAK_ADI = { elle: 'Elle', terminal: 'Terminal' } as const;
const URUN_SAYFASI = 10;
const IZGARA = 'recete-rota-sureler';
const SUZGECLER: ReadonlyArray<{ deger: SureSuzgeci; baslik: string }> = [
  { deger: '', baslik: 'Bütün adımlar' }, { deger: 'bekleyen', baslik: 'Bekleyen ölçümü olanlar' },
  { deger: 'sapan', baslik: `Teorikten %${String(SAPMA_ESIGI_YUZDE)}'ten fazla sapanlar` },
];
const GRUPLAR: readonly TabloGrupSecenegi<SureSatiri>[] = [{ anahtar: 'urun', baslik: 'Ürün', yol: (s) => [`${s.kod} ${s.ad}`] }];

const teorikDk = (a: SureAdimi, t: Tur): number | null => ondalik(a.teorik[`${t}Dk`]);
const ortancaDk = (a: SureAdimi, t: Tur): number | null => {
  const oz = a.ozet[t];
  const o = a.olcum[t];
  return oz ? ondalik(oz.ortancaDk) : o ? ondalik(o.sureDk) : null;
};
const sapma = (a: SureAdimi, t: Tur): number | null => {
  const oz = a.ozet[t];
  const teorik = { hazirlikDk: ondalik(a.teorik.hazirlikDk), islemDk: ondalik(a.teorik.islemDk), degisimDk: ondalik(a.teorik.degisimDk) };
  return oz ? sapmaYuzdesi(ondalik(oz.ortancaDk), karsilastirmaTeorigi(teorik, t)) : null;
};
const planFarkli = (a: SureAdimi): boolean => planTeoriktenFarkli(
  { hazirlikDk: ondalik(a.teorik.hazirlikDk), islemDk: ondalik(a.teorik.islemDk), degisimDk: ondalik(a.teorik.degisimDk) },
  { hazirlikDk: ondalik(a.etkin.hazirlikDk), birimSureDk: ondalik(a.etkin.birimSureDk), islemDk: ondalik(a.etkin.islemDk), degisimDk: ondalik(a.etkin.degisimDk) },
);
const SIRA_DEGERLERI: Readonly<Record<string, (s: SureSatiri) => string | number | null>> = {
  urun: (s) => s.kod, opNo: (s) => s.adim.opNo, degisimOrani: (s) => ondalik(s.adim.teorik.degisimOraniYuzde),
  ...Object.fromEntries(TURLER.flatMap(([t]) => [
    [`t-${t}`, (s: SureSatiri) => teorikDk(s.adim, t)], [`g-${t}`, (s: SureSatiri) => ortancaDk(s.adim, t)],
  ])),
};

export const SURELER_ACIKLAMASI = 'Her rota adımının teorik süresi ve gerçekleşen ölçümü. Çevrim = işlem + değişim; Değişim % = değişim ÷ işlem × 100 '
  + '(işlem boş ya da 0 ise boş). Plan teorik süreyle hesaplanır. Gerçekleşen değer elle girilir ya da terminalden gelir ve ölçüm olarak bekler; '
  + 'kabul edilince ürünün rota taslağına teorik süre olarak yazılır, taslak yürürlüğe girince plan onu kullanır. Gerçekleşen hücresi son boşaltmadan '
  + `sonraki ölçümlerin ortancasını, sayısını ve aralığını gösterir; Kabul et ortancayı yazar. Sapma teorikten farktır, %${String(SAPMA_ESIGI_YUZDE)} üstü uyarıdır. `
  + 'Ortanca bütün makinelerin ölçümlerindendir. Plan sütunu yalnız plan teorikten farklı süre kullanıyorsa dolar.';

export function Sureler({ veri, yetki, kimlik }: EkranOzellikleri) {
  const { durum } = veri;
  const telefon = useTelefon();
  const { calistir } = useR2Komutu();
  const { bildir } = useBildirim();
  const [arama, aramaYaz] = useState('');
  // 2559 a/3: Operasyonlar'daki "Kullanım: n adım" bu bölümü o operasyona süzülmüş açar (kimlik operasyon tipi kimliğidir); ayrı tablo yok.
  const [opId, opIdYaz] = useState(() => (kimlik !== null && durum.opdefs?.some((x) => x.id === kimlik) ? kimlik : ''));
  const [sayfa, sayfaYaz] = useState(1);
  const [suzgec, suzgecYaz] = useState<SureSuzgeci>('');

  const urunler = useMemo(() => {
    if (durum.routes === null || durum.routeRevs === null || durum.items === null) return null;
    const rotalar = durum.routes;
    const revler = durum.routeRevs;
    return durum.items
      .filter((i) => i.type !== 'ham' && rotalar[i.id] !== undefined)
      .sort((a, b) => a.code.localeCompare(b.code, 'tr'))
      .map((i) => ({ urun: i, rev: revler.find((r) => r.itemId === i.id && r.status === 'yururlukte' && r.rotaStandart !== false) ?? null }))
      // Süzgeçte ürün, yürürlükteki revizyonunda (yoksa rotasında) o operasyonun adımı varsa kalır.
      .filter(({ urun, rev }) => !opId || (rev?.data.steps ?? rotalar[urun.id]?.steps ?? []).some((a) => a.opId === opId));
  }, [durum.routes, durum.routeRevs, durum.items, opId]);
  const kullanilan = useMemo(() => {
    const idler = new Set(Object.values(durum.routes ?? {}).flatMap((r) => r.steps.map((a) => a.opId)));
    return (durum.opdefs ?? []).filter((x) => idler.has(x.id) || x.id === opId).sort((a, b) => a.code.localeCompare(b.code, 'tr'));
  }, [durum.routes, durum.opdefs, opId]);

  const q = arama.trim().toLocaleLowerCase('tr-TR');
  const suzulen = urunler === null ? [] : q ? urunler.filter((u) => `${u.urun.code} ${u.urun.name}`.toLocaleLowerCase('tr-TR').includes(q)) : urunler;
  const gorunen = suzulen.slice((sayfa - 1) * URUN_SAYFASI, sayfa * URUN_SAYFASI);
  const revliler = gorunen.filter((u) => u.rev !== null);
  const okumalar = useSurelerListesi(revliler.map((u) => Number(u.rev?.id)));

  const satirlar = revliler.flatMap((u, i): SureSatiri[] => {
    const d = okumalar[i]?.data;
    if (!d) return [];
    return d.adimlar
      .filter((a) => (opId === '' || String(a.operasyonTipi.id) === opId)
        && sureSuzgecindenGecer(suzgec, TURLER.some(([t]) => a.olcum[t] !== null), TURLER.map(([t]) => sapma(a, t))))
      .map((adim) => ({ urunId: u.urun.id, kod: u.urun.code, ad: u.urun.name, revNo: u.rev?.no ?? null, makineId: d.makineId, adim }));
  });

  const sutunlar = useMemo((): Sutun<SureSatiri>[] => {
    const elleYaz = async (s: SureSatiri, tur: Tur, ham: string): Promise<boolean> => {
      const g = sayiGirdisi(ham);
      if (!g.tamam) { bildir('hata', g.ileti); return false; }
      const hata = await calistir('rota-olcum-yaz', {
        adimId: s.adim.adimId, tur, sureDk: g.deger, makineId: s.makineId, okunanId: s.adim.sonKayit[tur],
      }, { sureler: true });
      return hata === null;
    };
    const kabulEt = (s: SureSatiri, tur: Tur) => {
      const olcum = s.adim.olcum[tur];
      if (!olcum) return;
      void calistir('rota-olcum-kabul', {
        adimId: s.adim.adimId, tur, olcumId: olcum.id, deger: 'ortanca', makineId: s.makineId, okunanId: s.adim.sonKayit[tur],
      }, {
        sureler: true, basari: 'Ortanca kabul edildi; ürünün rota taslağına teorik süre olarak yazıldı. Taslak yürürlüğe girince plan bunu kullanır.',
        // ROT-4 ve 2564 a: taslak yürürlükteki revizyondan açılmadıysa ya da ortanca 3'ten az ölçümdense sahibi uyarı döner; kabul yapılmıştır.
        sonuc: (v) => { const u = (v as { uyari?: unknown } | null)?.uyari; if (typeof u === 'string' && u !== '') bildir('bilgi', u); },
      });
    };
    const gerceklesen = (s: SureSatiri, tur: Tur, etiket: string) => {
      const a = s.adim;
      const o = a.olcum[tur];
      const oz = a.ozet[tur];
      const ortanca = ortancaDk(a, tur);
      const sp = sapma(a, tur);
      const ad = `${s.kod} OP ${String(a.opNo)}`;
      if (!yetki.rotaSureKabul && ortanca === null && !o) return null;
      return (
        <span className="tc-rr2-olcum" data-tur={tur}>
          {yetki.rotaSureKabul
            ? <SatirGirdisi sayi deger={virgullu(ortanca)} etiket={`Gerçekleşen ${etiket.toLocaleLowerCase('tr-TR')} dakika, ${ad}`} kaydet={(v) => elleYaz(s, tur, v)} />
            : <span>{sayi(ortanca)}</span>}
          {sp !== null && (
            <span title={`Ortancanın teorikten sapması; ±%${String(SAPMA_ESIGI_YUZDE)} üstü uyarıdır.`}><Rozet ton={sapiyor(sp) ? 'uyari' : 'bilgi'} gorunum={sapiyor(sp) ? 'dolu' : 'cizgi'}>{sapmaMetni(sp)}</Rozet></span>
          )}
          {o && <span title="Son ölçümün kaynağı"><Rozet ton={o.kaynak === 'terminal' ? 'uyari' : 'bilgi'}>{KAYNAK_ADI[o.kaynak]}</Rozet></span>}
          {oz && (
            <small className="tc-rr2-olcum-ozet">
              {oz.n === 1 ? '1 ölçüm' : `${String(oz.n)} ölçüm · ${sayi(ondalik(oz.enAzDk))}–${sayi(ondalik(oz.enCokDk))}`}
              {oz.n < AZ_OLCUM && (
                <span className="tc-rr2-olcum-az" title={`Ortanca ${String(AZ_OLCUM)}'ten az ölçümden; kabul edilebilir ama güvenilirliği düşüktür.`}> · {String(AZ_OLCUM)}'ten az ölçüm</span>
              )}
            </small>
          )}
          {o && yetki.rotaSureKabul && (
            <Dugme simge="check" onClick={() => kabulEt(s, tur)} aria-label={`${etiket} ortancasını kabul et, ${ad}`}>Kabul et</Dugme>
          )}
        </span>
      );
    };
    return [
      // Revizyon ürünün altında yazılır (ayrı sütun ilk ekranda yer tutuyordu).
      { anahtar: 'urun', baslik: 'Ürün', sabit: 'sol', sirala: true, csv: (s) => `${s.kod} ${s.ad} Rev ${s.revNo ?? YOK}`,
        hucre: (s) => <span className="tc-rr2-iki"><b>{s.kod}</b><small>{s.ad} · Rev {s.revNo ?? YOK}</small></span> },
      { anahtar: 'opNo', kartta: true, baslik: 'Op no', hizala: 'sag', mono: true, kirilmaz: true, sirala: true, csv: (s) => s.adim.opNo, hucre: (s) => <b>{String(s.adim.opNo)}</b> },
      { anahtar: 'operasyon', kartta: true, baslik: 'Operasyon', sirala: true, csv: (s) => s.adim.operasyonTipi.ad, hucre: (s) => s.adim.operasyonTipi.ad },
      { anahtar: 'kaynak', kartta: true, baslik: 'Kaynak', sirala: true, csv: (s) => kaynakParcalari(s.adim)?.join(' ') ?? null, hucre: (s) => {
          const k = kaynakParcalari(s.adim);
          return k === null ? null : <span className="tc-rr2-iki tc-rr2-sure-kaynak"><b>{k[0]}</b>{k[1] !== null && <small>{k[1]}</small>}</span>;
        } },
      ...SUTUN_TURLERI.flatMap(([t, e, kisa]): Sutun<SureSatiri>[] => [
        {
          anahtar: `t-${t}`, kartta: true, baslik: `Teorik ${kisa}`, hizala: 'sag', mono: true, kirilmaz: true, sirala: true, bossaGizle: t === 'degisim',
          csv: (s) => teorikDk(s.adim, t), hucre: (s) => { const v = teorikDk(s.adim, t); return v === null ? null : sayi(v); },
        },
        {
          anahtar: `g-${t}`, kartta: true, kartTamSatir: true, baslik: `Gerçek ${kisa}`, hizala: 'sag', sirala: true,
          csv: (s) => ortancaDk(s.adim, t), hucre: (s) => gerceklesen(s, t, e),
        },
      ]),
      { anahtar: 'degisimOrani', baslik: 'Değişim %', hizala: 'sag', mono: true, kirilmaz: true, sirala: true, bossaGizle: true,
        csv: (s) => ondalik(s.adim.teorik.degisimOraniYuzde), hucre: (s) => { const v = ondalik(s.adim.teorik.degisimOraniYuzde); return v === null ? null : oranMetni(v); } },
      // Plan sütunu (2564 a/4): yalnız planın teorikten farklı süre kullandığı adımda dolar; listede hiç yoksa sütun çizilmez.
      { anahtar: 'plan', kartta: true, kartTamSatir: true, baslik: 'Plan', bossaGizle: true,
        csv: (s) => (planFarkli(s.adim) ? 'Teorikten farklı' : null), hucre: (s) => (planFarkli(s.adim) ? (
          <span className="tc-rr2-iki">
            <b>Teorikten farklı</b>
            <small>Planda: hazırlık + ayar {sayi(ondalik(s.adim.etkin.hazirlikDk))}, işlem {sayi(ondalik(s.adim.etkin.islemDk))}, değişim {sayi(ondalik(s.adim.etkin.degisimDk))} dk</small>
          </span>
        ) : null) },
    ];
  }, [yetki.rotaSureKabul, calistir, bildir]);

  const izgara = useIzgaraListesi({ anahtar: IZGARA, sutunlar, satirlar, siraDegeri: SIRA_DEGERLERI });

  if (urunler === null) {
    return (
      <div className="tc-rr2" data-parca="R2">
        <DurumKutusu durum="bos" mesaj="Ürün ya da rota okuma yetkiniz yok; bu bölüm boş görünür. Yetki yöneticiden istenir." />
      </div>
    );
  }
  const revsiz = gorunen.filter((u) => u.rev === null);
  const hatali = revliler.flatMap((u, i) => (okumalar[i]?.isError ? [{ u, o: okumalar[i] }] : []));
  const bekliyor = okumalar.some((o) => o.isPending);
  const suzgecDugmesi = telefon ? null : (
    <Dugme simge="search" title="Sütun süzgeci" aria-pressed={izgara.suzgecAcik} onClick={() => { izgara.suzgecAc(!izgara.suzgecAcik); }}>Süzgeç satırı</Dugme>
  );
  const bosMesaj = izgara.suzuluyor ? 'Sütun süzgeciyle eşleşen adım yok.'
    : suzgec !== '' ? 'Bu sayfadaki ürünlerde süzgece uyan adım yok.'
      : opId !== '' ? 'Bu sayfadaki ürünlerde bu operasyonun adımı yok.' : 'Bu sayfadaki ürünlerin yürürlükteki revizyonlarında adım yok.';

  return (
    <div className="tc-rr2" data-parca="R2">
      {urunler.length === 0 && opId === '' && (
        <DurumKutusu durum="bos" mesaj="Rotası olan ürün yok. Ürün ve rotalar bölümünde rota oluşturunca adımlar burada görünür." />
      )}
      {urunler.length === 0 && opId !== '' && <DurumKutusu durum="bos" mesaj="Bu operasyonu kullanan yürürlükte rota adımı yok." />}
      {revsiz.length > 0 && (
        <p className="tc-rr2-not">
          Yürürlükteki rota revizyonu olmayan ürünler ({String(revsiz.length)}): {revsiz.map((u) => u.urun.code).join(', ')}. Süreleri revizyon yürürlüğe girince görünür.
        </p>
      )}
      {hatali.length > 0 && (
        <DurumKutusu
          durum="hata" mesaj={`Süreler okunamadı: ${hatali.map(({ u, o }) => `${u.urun.code} (${o.error?.message || 'bilinmeyen hata'})`).join(', ')}`}
          yenile={() => { for (const { o } of hatali) void o.refetch(); }}
        />
      )}
      {(urunler.length > 0 || opId !== '') && (
        <>
          <p className="tc-rr2-not" role="status" aria-label="Adım sayısı">
            {izgara.satirlar.length === satirlar.length ? `${String(satirlar.length)} adım` : `${String(izgara.satirlar.length)} / ${String(satirlar.length)} adım`}
            {` · ${String(suzulen.length)} üründen ${String(gorunen.length)} ürün bu sayfada · süreler dakikadır`}
          </p>
          <Tablo
            etiket="Süreler" kip="kayit" sutunlar={sutunlar} satirlar={izgara.satirlar} satirAnahtari={(s) => s.adim.adimId}
            yukleniyor={bekliyor && satirlar.length === 0}
            bosMesaj={suzulen.length === 0 && q !== '' ? 'Aramaya uyan ürün yok.' : bosMesaj}
            bosEylem={izgara.suzuluyor ? <Dugme simge="x" onClick={izgara.suzgeciTemizle}>Süzgeci temizle</Dugme> : undefined}
            siralama={izgara.siralama} siralamaDegistir={izgara.siralamaDegistir} izgara={izgara.izgara}
            arac={{
              arama: { deger: arama, degistir: (v) => { aramaYaz(v); sayfaYaz(1); }, etiket: 'Ürün ara', yerTutucu: 'Ürün kodu ya da adı ara…' },
              suzgec: { etiket: 'Ölçüm süzgeci', secenekler: SUZGECLER, secili: suzgec, sec: (d) => { suzgecYaz(d as SureSuzgeci); } },
              gorunum: { ...izgara.gorunum, gruplar: GRUPLAR },
              csv: { ad: 'sureler', satirlar: izgara.satirlar },
              sag: (
                <>
                  <select className="tc-alan-kutu tc-rr2-girdi" value={opId} aria-label="Operasyon" onChange={(o) => { opIdYaz(o.target.value); sayfaYaz(1); }}>
                    <option value="">Tüm operasyonlar</option>
                    {kullanilan.map((x) => <option key={x.id} value={x.id}>{x.code} {x.name}</option>)}
                  </select>
                  {suzgecDugmesi}
                </>
              ),
            }}
          />
          <Sayfalama sayfa={sayfa} sayfaBoyu={URUN_SAYFASI} toplam={suzulen.length} degistir={sayfaYaz} etiket="Ürün sayfaları" />
        </>
      )}
    </div>
  );
}
