import { useState, type ComponentProps } from 'react';
import { Dugme, Pencere, Simge } from '../../../../ortak/arayuz/index.ts';
import { sayi as sayiYaz } from '../cekirdek/bicim.ts';
import type { IstasyonSepetleriCevabi } from '#paylasilan/sozlesme/stok.ts';
import { adetMetni, adimMalzemesiniIste, buradaUretilen, CikanSepet, EtiketSatiri, IstasyonSepetleri, KaliteRozeti, satirAnahtari, teslimeUygun, useAdimMalzemeSayilari, useIsMalzemeDurumu, useIstasyonSepetiSayilari, useIstasyonSepetleri } from '../../baglanti.ts';

// Terminalin iki sepeti (745, karar 758 a; 317 b'nin yerine): gelen önceki istasyonun ürettiğidir (teslim al, çekme), çıkan burada
// üretilendir (sonraki istasyona, itme). Çip iki sayıyı söyler, dokununca sepetler açılır.
export function Sepetler({ istasyon, emirId }: { istasyon: string; emirId: number | null }) {
  const { istasyonId } = useIsMalzemeDurumu(istasyon, emirId);
  const sayi = useIstasyonSepetiSayilari(istasyonId, emirId);
  const [acikEmir, setAcikEmir] = useState<number | null>(null);
  if (istasyonId === null) return null;
  return (
    <>
      {emirId !== null && sayi !== null && (
        <button type="button" className="tc-ay1-malzeme-cip" data-ton={sayi.gelen > 0 ? 'bilgi' : undefined} onClick={() => setAcikEmir(emirId)}>
          <Simge ad="layers" boyut="k" /><span>Sepet</span><b>Gelen {sayi.gelen} · Çıkan {sayi.cikan}</b>
        </button>
      )}
      {acikEmir !== null && (
        <Pencere acik kapat={() => setAcikEmir(null)} baslik="Sepetler" tur="yan">
          <IstasyonSepetleri istasyonId={istasyonId} uretimEmriId={acikEmir} />
        </Pencere>
      )}
    </>
  );
}

// 1337 a: adım bitince biten emrin çıkan sepeti "İş emri tamamlandı" özetinin içindedir ("Sonraki istasyona"); ayrı pencere açılmaz.
// Terminal bu arada sıradaki işe geçse de özet biten emrin parçasını gösterir.
export function BitenSepet({ istasyon, emirId }: { istasyon: string; emirId: number }) {
  const { istasyonId } = useIsMalzemeDurumu(istasyon, emirId);
  return istasyonId === null ? null : <CikanSepet istasyonId={istasyonId} uretimEmriId={emirId} />;
}

// 4564 a (C): sayı panelinin altında iki tüp. Giren: elde (istasyondaki girdinin kaç adete yettiği) ve gelecek (önceki istasyonda bekleyen
// ve yoldaki); Çıkan: teslim edildi (bu istasyondan giden, yoldaki dahil) ve bekliyor (burada üretilmiş, verilmemiş). İkisi de hedef
// ölçeğindedir, soldan dolar. Tüpün kendisi düğmedir ve sepet penceresini açar; komutlar sepet satırlarınındır, yeni komut yoktur.
// Elde kalan işe yetmiyorsa sayı uyarı renginde, eksik adet ipucunda ve okunan adda. Okunamayan sayı "—" yazar, sıfır uydurulmaz; okunamayan parça çizilmez. Emir bağı yoksa tüp yoktur.
type Parca = { c: 'elde' | 'gelecek' | 'edilen' | 'bekleyen'; ad: string; n: number | null; eksik?: number | null };
export const TUP_YONU = {
  gelen: { ad: 'Giren', eylem: 'Teslim al', simge: 'download' },
  cikan: { ad: 'Çıkan', eylem: 'Teslim et', simge: 'upload' },
} as const;

// 4698: düğme olan tüpte eylemin adı yazar (Teslim al, Teslim et); `hazir` şimdi alınacak ya da verilecek parça olduğunu söyler, yoksa yazı
// sönüktür ama tüp yine açılır ve pencere nedenini yazar.
function Tup({ yon, hedef, parcalar, ac, hazir = false, kucuk = false, ince = false }: { yon: 'gelen' | 'cikan'; hedef: number; parcalar: Parca[]; ac: (() => void) | null; hazir?: boolean; kucuk?: boolean; ince?: boolean }) {
  const t = TUP_YONU[yon];
  let x = 0;
  const dolgu = parcalar.map((p) => {
    const w = p.n === null || !(hedef > 0) ? 0 : Math.max(0, Math.min(100 - x, (p.n / hedef) * 100));
    const r = <rect key={p.c} data-c={p.c} x={x} y="0" width={w} height="10" />;
    x += w;
    return r;
  });
  const ozet = parcalar.map((p) => `${p.ad.toLocaleLowerCase('tr-TR')} ${p.n === null ? 'okunamadı' : sayiYaz(p.n)}${p.eksik ? ` (${sayiYaz(p.eksik)} eksik)` : ''}`).join(', ');
  const govde = (
    <>
      <span className="tc-sp-tup-ad"><Simge ad={t.simge} boyut="k" /><span>{t.ad}</span>{ac ? <span className="tc-sp-tup-eylem" data-hazir={hazir || undefined}>{t.eylem}<Simge ad="chev-right" boyut="k" /></span> : null}</span>
      <span className="tc-sp-tup-cubuk" aria-hidden="true"><svg viewBox="0 0 100 10" preserveAspectRatio="none">{dolgu}</svg></span>
      <span className="tc-sp-tup-lejant">
        {parcalar.map((p) => (
          <span key={p.c} data-c={p.c} data-eksik={p.eksik ? '' : undefined} title={p.eksik ? `Kalan işe ${sayiYaz(p.eksik)} adet eksik (gelecek hariç)` : undefined}>
            <i aria-hidden="true" />{p.ad}
            <b className="tc-ay1-mono">{p.n === null ? '—' : sayiYaz(p.n)}</b>
            {p.eksik && (kucuk || ince) ? <small className="tc-sp-tup-eksik">{sayiYaz(p.eksik)} eksik</small> : null}
          </span>
        ))}
      </span>
    </>
  );
  return ac
    ? <button type="button" className="tc-sp-tup tc-ay1-tup" data-yon={yon} aria-label={`${t.eylem}: ${t.ad.toLocaleLowerCase('tr-TR')}, ${ozet}`} onClick={ac}>{govde}</button>
    : <div className="tc-sp-tup tc-ay1-tup" data-yon={yon} data-kucuk={kucuk || undefined} data-ince={ince || undefined} role="group" aria-label={`${t.ad}: ${ozet}`}>{govde}</div>;
}

export function SayacTupleri({ istasyon, emirId, urunKodu, hedef, etiketli = true }: { istasyon: string; emirId: number | null; urunKodu: string | null; hedef: number; etiketli?: boolean }) {
  const { durum, istasyonId } = useIsMalzemeDurumu(istasyon, emirId);
  const s = useIstasyonSepetiSayilari(istasyonId, emirId, urunKodu);
  const [acik, setAcik] = useState<'gelen' | 'cikan' | null>(null);
  const y = durum?.yetme ?? null;
  const ac = (yon: 'gelen' | 'cikan') => (istasyonId !== null && emirId !== null ? () => setAcik(yon) : null);
  // Emir bağı olmayan işte sepet ve girdi okunmaz: tüp çizilmez, sayaç tek başına kalır.
  if (emirId === null) return null;
  return (
    <div className="tc-sp-tupler">
      <Tup yon="gelen" hedef={hedef} ac={ac('gelen')} hazir={(s?.gelen ?? 0) > 0} parcalar={[
        { c: 'elde', ad: 'Elde', n: y?.adetlik ?? null, eksik: y && y.adetlik < y.kalanAdet ? y.kalanAdet - y.adetlik : null },
        { c: 'gelecek', ad: 'Gelecek', n: s?.gelenAdet ?? null },
      ]} />
      <Tup yon="cikan" hedef={hedef} ac={ac('cikan')} hazir={s?.teslimHazir ?? false} parcalar={[
        { c: 'edilen', ad: 'Edildi', n: s?.edilenAdet ?? null },
        { c: 'bekleyen', ad: 'Bekliyor', n: s?.cikanAdet ?? null },
      ]} />
      {etiketli ? <SayacEtiketi istasyon={istasyon} emirId={emirId} urunKodu={urunKodu} /> : null}
      {acik !== null && istasyonId !== null ? <SepetPenceresi yon={acik} istasyonId={istasyonId} emirId={emirId} kapat={() => setAcik(null)} /> : null}
    </div>
  );
}

export function SepetPenceresi({ yon, istasyonId, emirId, kapat }: { yon: 'gelen' | 'cikan'; istasyonId: number; emirId: number; kapat: () => void }) {
  return (
    <Pencere acik kapat={kapat} baslik={TUP_YONU[yon].eylem} tur="yan">
      <IstasyonSepetleri istasyonId={istasyonId} uretimEmriId={emirId} once={yon} />
    </Pencere>
  );
}

// 4569 a: Çıkan tüpünün altında etiket satırı; Etiketler penceresini açar. Darda Düzelt'in altında ayrı durur (4698).
export function SayacEtiketi({ istasyon, emirId, urunKodu }: { istasyon: string; emirId: number | null; urunKodu: string | null }) {
  const { istasyonId } = useIsMalzemeDurumu(istasyon, emirId);
  return istasyonId === null || emirId === null ? null : <EtiketSatiri istasyonId={istasyonId} uretimEmriId={emirId} urunKodu={urunKodu} />;
}

// 4646: Rota sekmesinde adımın satırındaki küçük tüp (Giren: Elde, Gelecek; Çıkan: Edildi, Bekliyor); sayacın altındaki tüplerle aynı
// tanım ve okuma, adımın istasyonu için. Okunamayan (kapsam dışı istasyon dahil) ya da istasyonu olmayan adımda "—" yazar, çizilmez.
// `etiketli`: tüpün adı (Giren, Çıkan) yazılır; tabloda başlık sütundadır, telefonun adım listesinde tüpün kendisindedir.
export function AdimTupu({ yon, istasyonId, emirId, opNo, urunKodu, hedef, etiketli = false }: { yon: 'gelen' | 'cikan'; istasyonId: number | null; emirId: number; opNo: number; urunKodu: string | null; hedef: number; etiketli?: boolean }) {
  const s = useAdimMalzemeSayilari(istasyonId, emirId, opNo, urunKodu);
  const t = TUP_YONU[yon];
  const on = etiketli ? `${t.ad} ` : '';
  if (s === undefined) return <span className="tc-ay1-rs-tup-yok" aria-label={`${t.ad}: okunuyor`}>{on}…</span>;
  if (s === null) return <span className="tc-ay1-rs-tup-yok" aria-label={`${t.ad}: okunamadı`} title="Okunamadı ya da kapsamınız dışında">{on}—</span>;
  const parcalar: Parca[] = yon === 'gelen'
    ? [{ c: 'elde', ad: 'Elde', n: s.elde, eksik: s.eksik }, { c: 'gelecek', ad: 'Gelecek', n: s.gelecek }]
    : [{ c: 'edilen', ad: 'Edildi', n: s.edildi }, { c: 'bekleyen', ad: 'Bekliyor', n: s.bekliyor }];
  return <Tup yon={yon} hedef={hedef} parcalar={parcalar} ac={null} kucuk={!etiketli} ince={etiketli} />;
}

// 4646 D2 (kart a): rotadaki adımdan Malzeme iste. Okut paneli Malzeme iste bölümünde açılır: adımın en kısıtlı girdisi seçili, teslim yeri
// adımın istasyonu, Adet ilk değeri kalan iş için eksik adet. Girdisi bilinmeyen ya da okunamayan (kapsam dışı) adımda düğme yoktur;
// bitmiş adımda kapalıdır ve nedenini yazar (Arayüz ön bakışı). Sayılar tüplerle aynı okumadan gelir.
export function AdimMalzemeIste({ istasyonId, emirId, opNo, urunKodu, bitti, etiket }: { istasyonId: number | null; emirId: number; opNo: number; urunKodu: string | null; bitti: boolean; etiket: string }) {
  const s = useAdimMalzemeSayilari(istasyonId, emirId, opNo, urunKodu);
  const g = s?.girdi ?? null;
  if (istasyonId === null || g === null) return null;
  const ad = `OP ${String(opNo)} için malzeme iste`;
  if (bitti) {
    return (
      <span className="tc-ay1-rs-iste">
        <Dugme simge="plus" disabled aria-label={`${ad}: adım bitti`}>Malzeme iste</Dugme><small>Adım bitti</small>
      </span>
    );
  }
  return (
    <span className="tc-ay1-rs-iste">
      <Dugme simge="plus" aria-label={ad} title={`${g.kod ?? g.ad ?? 'Girdi'} · adımın istasyonuna`}
        onClick={() => adimMalzemesiniIste({ malzemeId: g.malzemeId, kod: g.kod, istasyonId, birAdet: g.birAdet, birim: g.birim, adet: s?.eksik ?? null, etiket })}>
        Malzeme iste
      </Dugme>
    </span>
  );
}

// 4637 F (D4): genişte sayaç ve tüplerin altında işin bekleyen malzemesi tek tabloda (F2): yön, etiket, malzeme, miktar, nereden ya da
// nereye ve satırın eylemi. Eylem (Teslim al / Teslim et) tüplerin açtığı sepet penceresini açar; komutlar ve okuma oradakiyle aynıdır
// (yeni uç yok). Alçak pencerede yalnız özet satırı kalır ("Gelen n · Çıkan m"), tuşlar ilk ekranda kalsın diye.
// Emir bağı, istasyon ya da bekleyen satır yoksa ya da okunamadıysa çizilmez.
type BekleyenSatir = { anahtar: string; yon: 'gelen' | 'cikan'; etiket: string | null; malzeme: string; miktar: string; yer: string; kalite?: ComponentProps<typeof KaliteRozeti>['durum'] };
export function bekleyenSatirlari(d: IstasyonSepetleriCevabi): BekleyenSatir[] {
  const ad = (kod: string | null, ad: string | null) => kod ?? ad ?? '—';
  return [
    ...d.gelen.yolda.map((t) => ({ anahtar: `y-${t.id}`, yon: 'gelen' as const, etiket: t.no, malzeme: t.malzemeAd ?? '—', miktar: adetMetni(t.miktar, t), yer: 'Yolda', kalite: t.kaliteDurumu })),
    ...d.gelen.bekleyen.map((x) => ({
      anahtar: `g-${x.kaynak.id}-${satirAnahtari(x)}`, yon: 'gelen' as const, etiket: x.partiEtiketi, malzeme: ad(x.kod, x.ad), miktar: adetMetni(x.miktar, x), yer: x.kaynak.ad, kalite: x.kaliteDurumu,
    })),
    ...d.cikan.filter(buradaUretilen).map((x) => ({
      anahtar: `c-${satirAnahtari(x)}`, yon: 'cikan' as const, etiket: x.partiEtiketi, malzeme: ad(x.kod, x.ad), miktar: adetMetni(x.miktar, x),
      yer: x.sonraki ? `OP ${x.sonraki.opNo} · ${x.sonraki.ad}` : '—', kalite: x.kaliteDurumu,
    })),
  ];
}
export function BekleyenMalzeme({ istasyon, emirId }: { istasyon: string; emirId: number | null }) {
  const { istasyonId } = useIsMalzemeDurumu(istasyon, emirId);
  const s = useIstasyonSepetleri(istasyonId, emirId);
  const [acik, setAcik] = useState<'gelen' | 'cikan' | null>(null);
  if (emirId === null || istasyonId === null || !s.data) return null;
  const satirlar = bekleyenSatirlari(s.data);
  if (!satirlar.length) return null;
  const gelen = satirlar.filter((x) => x.yon === 'gelen').length;
  const cikan = satirlar.length - gelen;
  return (
    <section className="tc-ay1-bekleyen-malzeme" aria-label="Bekleyen malzeme">
      <button type="button" className="tc-ay1-bekleyen-ozet" onClick={() => setAcik('gelen')}>
        <Simge ad="layers" boyut="k" /><b>Bekleyen malzeme</b><span>Gelen {sayiYaz(gelen)} · Çıkan {sayiYaz(cikan)}</span><Simge ad="chev-right" boyut="k" />
      </button>
      <table className="tc-ay1-bekleyen-tablo">
        <thead><tr><th scope="col">Yön</th><th scope="col">Etiket</th><th scope="col">Malzeme</th><th scope="col">Miktar</th><th scope="col">Nereden / Nereye</th><th scope="col" aria-label="Eylem" /></tr></thead>
        <tbody>
          {satirlar.map((x) => (
            <tr key={x.anahtar} data-yon={x.yon}>
              <td><span className="tc-ay1-bekleyen-yon"><Simge ad={x.yon === 'gelen' ? 'download' : 'upload'} boyut="k" />{x.yon === 'gelen' ? 'Gelen' : 'Çıkan'}</span></td>
              <td className="tc-ay1-mono">{x.etiket ?? '—'}</td>
              <td className="tc-ay1-mono">{x.malzeme}{x.kalite !== undefined && x.kalite !== 'serbest' && <> <KaliteRozeti durum={x.kalite} /></>}</td>
              <td className="tc-ay1-mono">{x.miktar}</td>
              <td>{x.yer}</td>
              <td>{x.yon === 'gelen' || teslimeUygun({ kaliteDurumu: x.kalite }) ? <button type="button" className="tc-ay1-bekleyen-eylem" onClick={() => setAcik(x.yon)}>{TUP_YONU[x.yon].eylem}</button> : null}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {acik !== null ? (
        <Pencere acik kapat={() => setAcik(null)} baslik="Sepetler" tur="yan">
          <IstasyonSepetleri istasyonId={istasyonId} uretimEmriId={emirId} once={acik} />
        </Pencere>
      ) : null}
    </section>
  );
}
