import { Fragment, useId, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { PlanCanliOzeti } from '#paylasilan/sozlesme/plan.ts';
import type { EmreUygulaCevabi, YeniRotaCevabi } from '#paylasilan/sozlesme/rota.ts';
import { Dugme, Pencere, Rozet, Simge, Tablo, type Sutun } from '../../../../ortak/arayuz/index.ts';
import { api } from '../../../../ortak/veri/api.ts';
import { sayi, YOK } from '../bicim.ts';
import type { EkranOzellikleri } from '../sekmeler.ts';
import { RR_ANAHTARI, RrHatasi } from '../veri.ts';
import type { useEmirKomutu } from './komut.ts';
import { acikMi, plandaMi, type Emir, type RotaFarki } from './kurallar.ts';

type Parca = YeniRotaCevabi['parcalar'][number];
const DEGISIM: Readonly<Record<Parca['degisim'], { metin: string; ton: 'bilgi' | 'uyari' | 'pasif' }>> = {
  degisti: { metin: 'Değişir', ton: 'bilgi' }, yeni: { metin: 'Girer', ton: 'uyari' }, cikacak: { metin: 'Çıkar', ton: 'pasif' }, yeri: { metin: 'Aynı rota', ton: 'pasif' },
};
const YER: Readonly<Record<NonNullable<Parca['yer']>, string>> = { tasinir: 'Montajdaki yeri değişir', girer: 'Bir yere daha girer', cikar: 'Bir yerden çıkar' };
const kodu = (p: Parca): string => p.kod ?? `#${String(p.malzemeId)}`;
// Şeritte ilk üç parça; tamamı penceredeki tablodadır.
const parcaMetni = (l: readonly Parca[]): string => `${l.slice(0, 3).map(kodu).join(', ')}${l.length > 3 ? ` ve ${String(l.length - 3)} parça daha` : ''}`;
// Emrin canlı planda işi varsa plan eski rotayla kuruludur. Plan okunamadıysa bilinmez; taslak plana girmez.
const planNotu = (o: Emir, canli: PlanCanliOzeti | undefined): string | null => {
  if (!plandaMi(o)) return null;
  if (canli === undefined) return 'Plan bu değişikliği bilmiyor; emir plandaysa planı yeniden kurun.';
  return [...canli.kuyruklar, ...(canli.kisiKuyruklari ?? [])].some((k) => k.isler.some((x) => x.anahtar.startsWith(`${o.no}|`))) ? 'Emir planda. Planı yeniden kurun.' : null;
};
const rotaMetni = (p: Parca): string => (p.degisim === 'degisti' && p.eskiHarf !== null && p.yeniHarf !== null ? `Rev ${p.eskiHarf} → Rev ${p.yeniHarf}` : `Rev ${p.yeniHarf ?? p.eskiHarf ?? YOK}`);
const SUTUNLAR: readonly Sutun<Parca>[] = [
  { anahtar: 'parca', baslik: 'Parça', kartTamSatir: true, hucre: (p) => <span className="tc-rr3-yr-parca"><b>{kodu(p)}</b>{p.ad !== null && <small>{p.ad}</small>}</span>, csv: kodu },
  { anahtar: 'rota', baslik: 'Rota', hucre: (p) => rotaMetni(p).split(' → ').map((x, i) => <Fragment key={x}>{i > 0 && ' → '}<span className="tc-rr3-yr-rota">{x}</span></Fragment>), csv: rotaMetni },
  {
    anahtar: 'degisim', baslik: 'Bu emirde', kartTamSatir: true,
    hucre: (p) => <span className="tc-rr3-yr-parca"><Rozet ton={DEGISIM[p.degisim].ton}>{DEGISIM[p.degisim].metin}</Rozet>{p.yer !== null && <small>{YER[p.yer]}</small>}{(p.serbestStok ?? 0) > 0 && <small>Stokta {sayi(p.serbestStok!)} serbest var, yine de üretilir</small>}</span>,
    csv: (p) => [DEGISIM[p.degisim].metin, ...(p.yer === null ? [] : [YER[p.yer]])].join(', '),
  },
];

// Emrin rotası yürürlüktekinden eskiyse uyarı. Çok katmanlı emirde (5693) alt parçaların rotası da sayılır ve uygulanabilirliği sunucu söyler;
// kullanıcı parçaları görüp onaylar. Tek katmanlı emir ve yetkisi olmayan kişi ekrandaki revizyon karşılaştırmasını görür.
export function YeniRotaSeridi({ emir: o, canli, fark, yetki, komut }: {
  emir: Emir; canli: PlanCanliOzeti | undefined; fark: RotaFarki | null; yetki: EkranOzellikleri['yetki']; komut: ReturnType<typeof useEmirKomutu>;
}) {
  const nedenKimligi = useId();
  const [pencere, setPencere] = useState(false);
  const okuma = useQuery({
    queryKey: [...RR_ANAHTARI, 'yeni-rota', o.id, o.surum] as const,
    enabled: yetki.rotaEmreKopyala && acikMi(o) && o.rotasiz !== true && o.rev !== null,
    queryFn: async () => {
      try { return await api.get<YeniRotaCevabi>(`/rota/emirler/${encodeURIComponent(o.id)}/yeni-rota`); } catch (h) { throw new RrHatasi(h); }
    },
    retry: false,
  });
  const y = okuma.data, rotasiDegisen = (y?.parcalar ?? []).filter((p) => p.degisim !== 'yeri');
  if (y?.cokKatmanli === true || pencere) {
    return (
      <>
        {y !== undefined && y.hal !== 'guncel' && !pencere && (
          <div className="tc-rr3-uyari-kutu" role="status" data-yeni-rota={y.hal}>
            <Simge ad="layers" />
            <span id={nedenKimligi}>
              {rotasiDegisen.length > 0 && `Bu emirdeki ${String(rotasiDegisen.length)} parçanın rotası yürürlüktekinden farklı: ${parcaMetni(rotasiDegisen)}. `}
              {y.neden}
            </span>
            <Dugme simge="rotate" disabled={y.hal === 'engelli'} aria-describedby={nedenKimligi} onClick={() => { setPencere(true); }}>Rotayı güncelle</Dugme>
          </div>
        )}
        {pencere && <YeniRotaPenceresi emir={o} canli={canli} yeni={y} okunuyor={okuma.isFetching} yenile={() => { void okuma.refetch(); }} komut={komut} kapat={() => { setPencere(false); }} />}
      </>
    );
  }
  if (fark === null || (yetki.rotaEmreKopyala && okuma.isPending)) return null;
  return (
    <div className="tc-rr3-uyari-kutu" role="status">
      <Simge ad="layers" />
      <span>
        Bu emir Rota {fark.eskiNo} ile açıldı; yürürlükte Rota {fark.yeniNo} var.
        {fark.eklenen.length > 0 && ` Rotaya eklenen: ${fark.eklenen.map((x) => `OP ${String(x.opNo)}${x.ad ? ` ${x.ad}` : ''}`).join(', ')}.`}
        {fark.cikan.length > 0 && ` Rotadan çıkan: ${fark.cikan.map((x) => `OP ${String(x)}`).join(', ')}.`}
        {' '}Başlamış ya da bitmiş adımlar değişmez.
      </span>
      {/* Okunamazsa emrin çok katmanlı olup olmadığı bilinmez; onaysız uygulanmasın diye önce yeniden okunur. */}
      {okuma.isError && <Dugme simge="rotate" onClick={() => { void okuma.refetch(); }}>Yeniden dene</Dugme>}
      {y !== undefined && (
        <Dugme
          simge="rotate" yukleniyor={komut.mesgul}
          onClick={() => {
            void komut.calistir('emir-rota-guncelle', { id: o.id }).then((c) => {
              if (!c.tamam) return;
              const degisen = (c.sonuc as { degisenler?: string[] } | null)?.degisenler ?? [];
              komut.bildir('tamam', degisen.length ? degisen.join(', ') : 'Emrin rotası güncellendi.');
            });
          }}
        >
          Rotayı güncelle
        </Dugme>
      )}
    </div>
  );
}

function YeniRotaPenceresi({ emir: o, canli, yeni: y, okunuyor, yenile, komut, kapat }: {
  emir: Emir; canli: PlanCanliOzeti | undefined; yeni: YeniRotaCevabi | undefined; okunuyor: boolean; yenile: () => void; komut: ReturnType<typeof useEmirKomutu>; kapat: () => void;
}) {
  const [hata, setHata] = useState<string | null>(null);
  const [sonuc, setSonuc] = useState<{ degisenler: string[]; uyari: string | null; plan: string | null } | null>(null);
  if (sonuc !== null) {
    return (
      <Pencere acik kapat={kapat} baslik={`${o.no} rotası güncellendi`} alt={<Dugme tur="birincil" onClick={kapat} data-ilk-odak>Kapat</Dugme>}>
        <div className="tc-rr3-arsiv">
          {sonuc.plan !== null && <p className="tc-rr3-uyari-kutu" role="status"><Simge ad="calendar" /><span>{sonuc.plan}</span></p>}
          {sonuc.uyari !== null && <p className="tc-rr3-uyari-kutu" role="status"><Simge ad="layers" /><span>{sonuc.uyari}</span></p>}
          {sonuc.degisenler.length === 0
            ? <p>Adımların işi değişmedi; emir yürürlükteki rotalara bağlandı.</p>
            : <ul className="tc-rr3-mesajlar" aria-label="Değişenler">{sonuc.degisenler.map((x) => <li key={x}>{x}</li>)}</ul>}
        </div>
      </Pencere>
    );
  }
  const uygulanir = y?.hal === 'uygulanabilir' && !okunuyor;
  const uygula = () => {
    if (y === undefined || !uygulanir) return;
    setHata(null);
    const plan = planNotu(o, canli);
    void komut.calistir('emir-rota-guncelle', { id: o.id, surum: y.surum, ozet: y.ozet }, undefined, true).then((c) => {
      if (c.tamam) { const s = c.sonuc as Partial<EmreUygulaCevabi> | null; setSonuc({ degisenler: s?.degisenler ?? [], uyari: s?.uyari ?? null, plan }); return; }
      setHata(c.hata ?? 'Rota güncellenemedi.');
      yenile();
    });
  };
  return (
    <Pencere
      acik kapat={kapat} baslik={`${o.no} rotası güncellensin mi?`}
      alt={(
        <>
          <Dugme onClick={kapat} disabled={komut.mesgul} data-ilk-odak>Vazgeç</Dugme>
          <Dugme tur="birincil" simge="rotate" disabled={!uygulanir} yukleniyor={komut.mesgul} onClick={uygula}>Rotayı güncelle</Dugme>
        </>
      )}
    >
      <div className="tc-rr3-arsiv">
        {hata !== null && <p className="tc-rr3-uyari-kutu" data-ton="engel" role="alert"><Simge ad="x" /><span>Emir değişmedi: {hata}</span></p>}
        {y?.neden != null && hata?.includes(y.neden) !== true && <p className="tc-rr3-uyari-kutu" data-ton="engel"><Simge ad="x" /><span>{y.neden}</span></p>}
        {y !== undefined && y.ezilen.length > 0 && (
          <div className="tc-rr3-uyari-kutu" data-kolon>
            <p className="tc-rr3-ym-baslik"><Simge ad="alert" /><span>Elle değiştirdiğiniz bu adımlar rotada da değişti; rotadaki yazılır:</span></p>
            <ul className="tc-rr3-mesajlar" aria-label="Rotadakiyle değişecek elle verilen değerler">{y.ezilen.map((x) => <li key={x}>{x}</li>)}</ul>
          </div>
        )}
        {y !== undefined && y.parcalar.length > 0 && <Tablo etiket="Değişen parçalar" sutunlar={SUTUNLAR} satirlar={y.parcalar} satirAnahtari={(p) => p.malzemeId} />}
        {y?.hal === 'uygulanabilir' && (
          <ul className="tc-rr3-mesajlar" aria-label="Güncellemenin sonuçları">
            <li>Adımlar ve malzeme ihtiyacı yürürlükteki rotalara geçer.</li>
            <li>Elle değiştirilen {y.ezilen.length > 0 && 'öteki '}tezgâh ve süreler kalır.</li>
            <li>Adet, teslim, sipariş bağı, satın alma ve ayrılan malzeme değişmez.</li>
          </ul>
        )}
      </div>
    </Pencere>
  );
}
