// 4731: üretim emri olmayan parçanın fasona gönderilmesi, firmada kalanın hurda ya da kayıp yazılması ve aynı parçadan birden çok
// gönderim varken hangisinin döndüğünün seçilmesi. Üçü de Depo işleri'nden açılır; ayrı sayfa yoktur.
import { useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { EmirsizDonusSecenekleri, EmirsizFasonCevabi, EmirsizFasonGovdesi, EmirsizFasonSecenekleriCevabi, FasonHurdaCevabi, FasonHurdaGovdesi, IsSatiri } from '#paylasilan/sozlesme/stok.ts';
import { AramaliAlan, Bant, BilgiListesi, Dugme, DurumKutusu, eksikNotu, FormKarti, Girdi, OzetliForm, Pencere, Secim, type FormOzetSatiri } from '../../ortak/arayuz/index.ts';
import { api, ApiHatasi } from '../../ortak/veri/api.ts';
import { yenidenDenenebilirMi } from '../../ortak/veri/istek-kimligi.ts';
import { anahtarlar } from './anahtarlar.ts';
import { BELIRSIZ_MIKTAR, belirsizMiktarVar, miktarGirdisi, miktarMetni } from './gorunum.ts';
import { MalzemeSecici } from './MalzemeSecici.tsx';
import { hataMetni, ikinciOnayMi, korumaliPost, useStokKomutu } from './ortak.tsx';

type Yer = EmirsizFasonSecenekleriCevabi['yerler'][number];
const yerAnahtari = (y: Yer): string => `${String(y.konumId)}:${y.partiId === null ? 'yok' : String(y.partiId)}`;
// Yazılan miktarın sınırı: null geçerli, metin nedenidir.
export function miktarHatasi(metin: string, enCok: string, birim: string): string | null {
  const yazilan = miktarGirdisi(metin), m = Number(yazilan);
  if (belirsizMiktarVar(yazilan)) return BELIRSIZ_MIKTAR;
  if (/\.\d{4,}$/.test(yazilan)) return 'En çok üç ondalık yazılır.';
  return metin.trim() !== '' && Number.isFinite(m) && m > 0 && m <= Number(enCok) ? null : `En çok ${miktarMetni(enCok)} ${birim} yazılır.`;
}

type Tasima = EmirsizFasonGovdesi['tasima'];
const TASIMA_ADI: Record<Tasima, string> = { biz: 'Biz götürürüz', firma: 'Firma alır' };
const BOS = { malzeme: '', yer: '', miktar: '', firma: '', islem: '', siparis: '', donus: '' };
export function EmirsizFasonPenceresi({ kapat }: { kapat: () => void }) {
  const [t, setT] = useState(BOS);
  const yaz = (d: Partial<typeof BOS>) => setT((x) => ({ ...x, ...d }));
  const malzemeId = /^\d{1,9}$/.test(t.malzeme) ? Number(t.malzeme) : 0;
  const q = useQuery({
    queryKey: anahtarlar.ayrinti('emirsiz-fason-secenekleri', malzemeId), enabled: malzemeId > 0,
    queryFn: () => api.get<EmirsizFasonSecenekleriCevabi>(`/stok/emirsiz-fason/secenekler?malzemeId=${String(malzemeId)}`),
  });
  const s = malzemeId > 0 ? q.data : undefined;
  const birim = s?.birim ?? 'adet';
  const yerler = s?.yerler ?? [];
  // Parça tek yerdeyse yer sorulmaz, dolu gelir.
  const yer = yerler.find((y) => yerAnahtari(y) === t.yer) ?? (yerler.length === 1 ? yerler[0] : undefined);
  const siparisler = (s?.siparisler ?? []).filter((x) => String(x.firmaId) === t.firma);
  const firma = s?.firmalar.find((f) => String(f.id) === t.firma);
  const hatalar = {
    malzeme: malzemeId > 0 ? null : 'Malzemeyi seçin.', yer: yer === undefined ? 'Nereden gideceğini seçin.' : null,
    miktar: t.miktar.trim() === '' ? 'Gidecek miktarı yazın.' : yer === undefined ? null : miktarHatasi(t.miktar, yer.miktar, birim),
    firma: firma === undefined ? 'Firmayı seçin.' : null, islem: t.islem.trim() === '' ? 'Yapılacak işlemi yazın.' : null,
  };
  const [hataNo, setHataNo] = useState(0);
  const gitti = useRef(false);
  const { komut, onayPenceresi } = useStokKomutu((g: EmirsizFasonGovdesi) => korumaliPost<EmirsizFasonCevabi>('/stok/emirsiz-fason', g), 'Fasona gönderim yazıldı.', kapat, (h) => h !== undefined);
  // Cevabı gelmeyen gönderim yazılmış olabilir: aynı düğme aynı istek kimliğiyle gider, öteki düğme ikinci gönderim açardı.
  const belirsiz = komut.isError && yenidenDenenebilirMi(komut.error) ? komut.variables.tasima : null;
  const ret = !komut.isError || ikinciOnayMi(komut.error) ? null
    : belirsiz === null ? hataMetni(komut.error) : `Cevap gelmedi, gönderim yazılmış olabilir. Değerleri değiştirmeden yine "${TASIMA_ADI[belirsiz]}" düğmesine basın ya da Depo işleri listesine bakın.`;
  const bosYer = s !== undefined && yerler.length === 0;
  // Malzeme seçilmeden alanlar gelmez; seçiliyken seçenekler okunana kadar gönderilecek yer ve firma yoktur.
  const engel = bosYer ? 'Bu malzemenin fasona çıkabilecek stoğu yok.' : malzemeId > 0 && s === undefined ? (q.isError ? 'Seçenekler okunamadı.' : 'Stok yerleri okunuyor.') : null;
  const gonder = (tasima: Tasima) => {
    if (gitti.current || engel !== null || (belirsiz !== null && belirsiz !== tasima)) return;
    if (yer === undefined || firma === undefined || Object.values(hatalar).some((x) => x !== null)) { setHataNo((n) => n + 1); return; }
    gitti.current = true;
    komut.mutate({
      malzemeId, partiId: yer.partiId, konumId: yer.konumId, firmaId: firma.id, miktar: miktarGirdisi(t.miktar), islem: t.islem.trim(),
      donusTarihi: t.donus === '' ? null : t.donus, tasima, ...(t.siparis === '' ? {} : { siparisSatirId: Number(t.siparis) }),
    }, {
      // Yerdeki stok bu arada değişmiş olabilir; sınır tazelenmiş miktarla yeniden denetlenir.
      onError: (h) => { gitti.current = false; if (!yenidenDenenebilirMi(h)) void q.refetch(); },
    });
  };
  const h = (a: keyof typeof hatalar): { hata?: string } => (hataNo > 0 && hatalar[a] !== null ? { hata: hatalar[a] } : {});
  const asan = t.miktar !== '' && hatalar.miktar !== null ? { hata: hatalar.miktar } : h('miktar');
  const suruyor = komut.isPending || komut.isSuccess;
  const miktar = hatalar.miktar === null ? `${miktarMetni(miktarGirdisi(t.miktar))} ${birim}` : null;
  const satirlar: FormOzetSatiri[] = [
    { ad: 'Malzeme', deger: malzemeId > 0 ? 'seçildi' : null, zorunlu: true, git: 'malzeme' },
    // Malzeme seçilmeden öteki alanlar çizilmez; özet olmayan alanı eksik saymaz.
    ...(s === undefined || bosYer ? [] : [
      { ad: 'Nereden', deger: yer?.konumKod ?? null, zorunlu: true, varsayilan: yer !== undefined && t.yer === '' ? 'tek yer' : false, git: 'yer' },
      { ad: 'Miktar', deger: miktar, zorunlu: true, git: 'miktar' },
      { ad: 'Firma', deger: firma?.ad ?? null, zorunlu: true, git: 'firma' }, { ad: 'İşlem', deger: t.islem.trim() || null, zorunlu: true, git: 'islem' },
      ...(siparisler.length === 0 ? [] : [{ ad: 'Sipariş', deger: siparisler.find((x) => String(x.siparisSatirId) === t.siparis)?.siparisNo ?? null, git: 'siparis' }]),
      { ad: 'Dönüş günü', deger: t.donus === '' ? null : t.donus.split('-').reverse().join('.'), git: 'donus' },
    ] satisfies FormOzetSatiri[]),
  ];
  return (
    <>
      <Pencere acik kapat={kapat} baslik="Emirsiz fasona gönder" formlu simge="truck">
        <OzetliForm
          ozet={{ baslik: 'Fasona gidecek', sonuc: miktar ?? 'Miktar yok', ...(engel === null ? eksikNotu(satirlar, hataNo > 0) : { not: engel }), satirlar }}
          gonder={() => { gonder('biz'); }} vazgec={kapat} suruyor={suruyor} kapali={engel !== null || belirsiz === 'firma'} hataNo={hataNo} kaydetAdi={TASIMA_ADI.biz}
          ekDugme={<Dugme simge="building" disabled={suruyor || engel !== null || belirsiz === 'biz'} onClick={() => { gonder('firma'); }}>{TASIMA_ADI.firma}</Dugme>}
        >
          {ret !== null && <Bant ton="hata">{ret}</Bant>}
          <FormKarti simge="box" baslik="Gidecek parça ve firma">
            <div className="tc-ozf-alanlar">
              <div data-tam="" data-git="malzeme"><MalzemeSecici etiket="Malzeme" zorunlu deger={t.malzeme} degistir={(malzeme) => { setT({ ...BOS, malzeme }); }} {...h('malzeme')} /></div>
              {q.isError && <div data-tam=""><DurumKutusu durum="hata" mesaj={hataMetni(q.error)} yenile={() => void q.refetch()} /></div>}
              {bosYer && <p data-tam="" className="tc-stok-bilgi tc-stok-bilgi-uyari" role="alert">{engel}</p>}
              {s && !bosYer && <>
                <div data-git="yer"><Secim etiket="Nereden" required bosSecenek="Seçin" value={yer === undefined ? '' : yerAnahtari(yer)} onChange={(e) => yaz({ yer: e.target.value })} {...h('yer')}
                  secenekler={yerler.map((y) => ({ deger: yerAnahtari(y), baslik: [y.konumKod, `${miktarMetni(y.miktar)} ${birim}`, y.lotNo === null ? null : `Lot ${y.lotNo}`].filter(Boolean).join(' · ') }))} /></div>
                <div data-yarim="" data-git="miktar"><Girdi etiket={`Miktar (${birim})`} required inputMode="decimal" autoComplete="off" value={t.miktar} onChange={(e) => yaz({ miktar: e.target.value })}
                  ipucu={yer === undefined ? undefined : `Bu yerde ${miktarMetni(yer.miktar)} ${birim} var.`} {...asan} /></div>
                <div data-yarim="" data-git="donus"><Girdi etiket="Dönüş günü" type="date" value={t.donus} onChange={(e) => yaz({ donus: e.target.value })} /></div>
                <div data-git="firma"><AramaliAlan etiket="Firma" zorunlu yerTutucu="Firma seçin" deger={t.firma} sec={(x) => yaz({ firma: x, siparis: '' })} secenekler={s.firmalar.map((f) => ({ deger: String(f.id), baslik: f.ad }))} {...h('firma')} /></div>
                <div data-git="islem"><Girdi etiket="Yapılacak işlem" required maxLength={200} value={t.islem} onChange={(e) => yaz({ islem: e.target.value })} {...h('islem')} /></div>
                {siparisler.length > 0 && <div data-git="siparis"><Secim etiket="Hizmet siparişi" bosSecenek="Sipariş yok" value={t.siparis} onChange={(e) => yaz({ siparis: e.target.value })}
                  secenekler={siparisler.map((x) => ({ deger: String(x.siparisSatirId), baslik: `${x.siparisNo} · ${miktarMetni(x.kalan)} ${x.birim} · ${x.kalemAdi}` }))} /></div>}
              </>}
            </div>
            {s && !bosYer && <p className="tc-stok-bilgi">Firma alırsa şimdi, biz götürürsek araç yüklenince çıkar; dönüşü listede bekler.</p>}
          </FormKarti>
        </OzetliForm>
      </Pencere>
      {onayPenceresi}
    </>
  );
}

export interface HurdaSatiri { kalemId: number; parca: string | null; firma: string | null; kalan: string; birim: string }
export const hurdaSatiri = (s: IsSatiri, kalemId: number): HurdaSatiri => ({ kalemId, parca: s.malzeme, firma: s.nereden, kalan: s.miktar ?? '0', birim: s.birim ?? 'adet' });
export function FasonHurdaPenceresi({ satir: s, kapat }: { satir: HurdaSatiri; kapat: () => void }) {
  const [miktar, setMiktar] = useState('');
  const [neden, setNeden] = useState('');
  const { komut, onayPenceresi } = useStokKomutu((g: FasonHurdaGovdesi) => korumaliPost<FasonHurdaCevabi>(`/stok/depo-sevk/${String(s.kalemId)}/hurda`, g), 'Firmada hurda yazıldı.', kapat);
  const hata = miktar === '' ? null : miktarHatasi(miktar, s.kalan, s.birim);
  const kalan = miktar === '' || hata !== null ? null : (Number(s.kalan) - Number(miktarGirdisi(miktar))).toFixed(4).replace(/\.?0+$/, '');
  return (
    <Pencere acik kapat={kapat} baslik="Firmada hurda / kayıp"
      alt={<><Dugme onClick={kapat}>Vazgeç</Dugme><Dugme tur="birincil" simge="check" disabled={miktar === '' || hata !== null || neden.trim().length < 3} yukleniyor={komut.isPending} onClick={() => komut.mutate({ miktar: miktarGirdisi(miktar), neden: neden.trim() })}>Kaydet</Dugme></>}>
      <div className="tc-stok-form">
        <BilgiListesi satirlar={[['Parça', s.parca], ['Firma', s.firma], ['Firmada kalan', `${miktarMetni(s.kalan)} ${s.birim}`]]} />
        <Girdi etiket={`Gelmeyecek miktar (${s.birim})`} required inputMode="decimal" value={miktar} onChange={(e) => setMiktar(e.target.value)} hata={hata ?? undefined}
          ipucu={kalan === null ? undefined : kalan === '0' ? 'Bekleyen kalmaz, satır listeden düşer.' : `Kalan ${miktarMetni(kalan)} ${s.birim} beklemeye devam eder.`} />
        <Girdi etiket="Neden" required maxLength={120} value={neden} onChange={(e) => setNeden(e.target.value)} />
        <p className="tc-stok-bilgi">Miktar stoktan fire olarak düşer. Hizmet siparişi değişmez; kalanı satın almada kapatılır.</p>
      </div>
      {onayPenceresi}
    </Pencere>
  );
}

// Aynı parçadan firmada birden çok gönderim varken sunucu 409 ile gönderimleri döner.
export type DonusSecenegi = EmirsizDonusSecenekleri['kalemler'][number];
export interface DonusSecimi { satirSirasi: number; kalemler: readonly DonusSecenegi[] }
export function donusSecimiBilgisi(hata: unknown): DonusSecimi | null {
  if (!(hata instanceof ApiHatasi)) return null;
  const a = (hata.govde as { ayrinti?: { alan?: string; kalemler?: DonusSecenegi[] } }).ayrinti;
  const sira = /^satirlar\.(\d+)\.sevkKalemiId$/.exec(a?.alan ?? '');
  return sira === null || !a?.kalemler ? null : { satirSirasi: Number(sira[1]), kalemler: a.kalemler };
}
const gun = (z: string): string => new Date(z).toLocaleDateString('tr-TR', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'Europe/Istanbul' });
export function DonusSecimPenceresi({ secim, sec, kapat }: { secim: DonusSecimi; sec: (k: DonusSecenegi) => void; kapat: () => void }) {
  return (
    <Pencere acik kapat={kapat} baslik="Hangi gönderim döndü?">
      <p>Bu parçadan firmada birden çok gönderim var. Seçtiğiniz gönderimin kalanından düşülür.</p>
      <ul className="tc-stok-donus-secim">
        {secim.kalemler.map((k) => (
          <li key={k.kalemId}><Dugme simge="building" onClick={() => sec(k)}>{[k.islem, `${miktarMetni(k.kalan)} ${k.birim ?? 'adet'} bekleniyor`, `${gun(k.gonderildi)} gitti`].join(' · ')}</Dugme></li>
        ))}
      </ul>
    </Pencere>
  );
}
