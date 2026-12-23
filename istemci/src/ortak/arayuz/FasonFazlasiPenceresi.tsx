import type { FasonFazlasiKalemi, MalKabulGovdesi } from '#paylasilan/sozlesme/stok.ts';
import { ApiHatasi } from '../veri/api.ts';
import { Dugme } from './Dugme.tsx';
import { Pencere } from './Pencere.tsx';
import './fason-fazlasi.css';

// 4827: fason dönüşünde firmada görünenden çok adet girildiyse sunucu yazmadan sorar (ONAY_GEREKLI, ayrıntı `fasonFazlasi`). Fason dönüşü
// yazan bütün ekranlar bu pencereyi açar; onay, kişinin pencerede gördüğü sayılarla aynı gövdeye yazılır.
export function fasonFazlasiBilgisi(hata: unknown): FasonFazlasiKalemi[] | null {
  if (!(hata instanceof ApiHatasi) || hata.govde.kod !== 'ONAY_GEREKLI') return null;
  const l = (hata.govde as { ayrinti?: { fasonFazlasi?: FasonFazlasiKalemi[] } }).ayrinti?.fasonFazlasi;
  return Array.isArray(l) && l.length > 0 ? l : null;
}

// Onay iş başına tek satırda durur: aynı işin öteki satırlarında kalan eski onay toplama ikinci kez girerdi.
export function fasonFazlasiniOnayla<G extends { satirlar: MalKabulGovdesi['satirlar'] }>(govde: G, kalemler: readonly FasonFazlasiKalemi[]): G {
  return {
    ...govde,
    satirlar: govde.satirlar.map((s, i) => {
      const k = s.fasonIsi && kalemler.find((x) => x.isEmriId === Number(s.fasonIsi!.isEmriId));
      if (!s.fasonIsi || !k) return s;
      const { fazlaBildirimi: _fazla, tasinmamisOnayi: _tasinmamis, ...fasonIsi } = s.fasonIsi;
      if (i !== k.satir) return { ...s, fasonIsi };
      return { ...s, fasonIsi: { ...fasonIsi, ...(k.fazla > 0 ? { fazlaBildirimi: k.fazla } : {}), ...(k.tasinmamis > 0 ? { tasinmamisOnayi: k.tasinmamis } : {}) } };
    }),
  };
}

export const fasonFazlasiOnayliMi = (govde: object): boolean => ((govde as Partial<MalKabulGovdesi>).satirlar ?? []).some((s) => (s.fasonIsi?.fazlaBildirimi ?? s.fasonIsi?.tasinmamisOnayi) !== undefined);

const isAdi = (k: FasonFazlasiKalemi): string => `${k.emirNo} OP ${String(k.opNo)}`;

// Kayıttan sonraki ileti; girilenin hepsi işlendiyse null.
export function fasonFazlasiSonucu(kalemler: readonly FasonFazlasiKalemi[] | undefined): string | null {
  if (!kalemler || kalemler.length === 0) return null;
  return kalemler.map((k) => `${isAdi(k)}: ${[
    `${String(k.islenecek)} adet yazıldı`,
    ...(k.fazla > 0 ? [`${String(k.fazla)} fazla bildirildi`] : []),
    ...(k.tasinmamis > 0 ? [`${String(k.tasinmamis)} adet firmada açık kaldı`] : []),
  ].join(', ')}.`).join(' ');
}

export function fasonFazlasiDugmesi(kalemler: readonly FasonFazlasiKalemi[]): string {
  const fazlaVar = kalemler.some((k) => k.fazla > 0);
  const [tek] = kalemler;
  if (kalemler.length === 1 && tek) return fazlaVar ? `${String(tek.islenecek)} işle, ${String(tek.fazla)} fazlayı bildir` : `${String(tek.islenecek)} işle`;
  return fazlaVar ? 'Görünenleri işle, fazlaları bildir' : 'Görünenleri işle';
}

function Kalem({ k }: { k: FasonFazlasiKalemi }) {
  const hasarli = k.girilen - k.islenecek - k.fazla - k.tasinmamis;
  return (
    <li>
      <p className="tc-fason-fazlasi-is"><strong>{isAdi(k)}</strong>{k.firmaAd === null ? null : <span> · {k.firmaAd}</span>}</p>
      <p>{k.fazla > 0 ? `Firmada ${String(k.firmada)} görünüyor` : `İşin kaydında firmada ${String(k.firmada)}`}, {k.girilen} girdiniz.</p>
      <dl className="tc-fason-fazlasi-sayilar">
        <div><dt>İşlenecek</dt><dd>{k.islenecek}</dd></div>
        {hasarli > 0 && <div><dt>Hasarlı</dt><dd>{hasarli}</dd></div>}
        {k.fazla > 0 && <div data-fazla><dt>Fazla</dt><dd>{k.fazla} adet</dd></div>}
        {k.tasinmamis > 0 && <div><dt>Açıkta kalacak</dt><dd>{k.tasinmamis}</dd></div>}
      </dl>
      {k.fazla > 0 && <p className="tc-fason-fazlasi-not">Fazla stoğa girmez; bildirimi işin kaydında kalır.</p>}
      {k.tasinmamis > 0 && <p className="tc-fason-fazlasi-not">{k.tasinmamis} adet stokta firmada görünmüyor: işlenmez, işin firmadaki açığında kalır.</p>}
    </li>
  );
}

// yazilan: bu dönüşten önce aynı kaydetmede yazılmış olan (Üretim akışında fasona gidiş); kişi onu yeniden girmesin.
export function FasonFazlasiPenceresi({ kalemler, yazilan, yukleniyor, onayla, vazgec }: {
  kalemler: readonly FasonFazlasiKalemi[] | null; yazilan?: string | undefined; yukleniyor: boolean; onayla: () => void; vazgec: () => void;
}) {
  return (
    <Pencere acik={kalemler !== null} kapat={vazgec} baslik={kalemler?.some((k) => k.fazla > 0) === false ? 'Firmadaki adet stokta eksik' : 'Firmadakinden fazla girdiniz'}
      alt={(
        <>
          <Dugme onClick={vazgec} disabled={yukleniyor} data-ilk-odak>Adedi düzelt</Dugme>
          {kalemler && <Dugme tur="birincil" onClick={onayla} yukleniyor={yukleniyor}>{fasonFazlasiDugmesi(kalemler)}</Dugme>}
        </>
      )}>
      {yazilan === undefined ? null : <p className="tc-fason-fazlasi-yazilan">{yazilan} Dönüş henüz kaydedilmedi.</p>}
      {kalemler && <ul className="tc-fason-fazlasi">{kalemler.map((k) => <Kalem key={k.isEmriId} k={k} />)}</ul>}
    </Pencere>
  );
}
