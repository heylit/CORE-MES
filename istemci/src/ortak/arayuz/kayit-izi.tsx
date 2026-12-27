import { useState } from 'react';
import type { KayitIzi, KayitOnayi } from '#paylasilan/kayit-izi.ts';
import { tesisSaati } from '#paylasilan/tesis-zamani.ts';
import type { SimgeAdi } from '../tasarim/simgeler.ts';
import { tarihSaatMetni, zamanMetni } from '../veri/zaman-metni.ts';
import { BalonluDugme } from './AyrintiliRozet.tsx';
import { Simge } from './Simge.tsx';
import type { Sutun } from './Tablo.tsx';
import './kayit-izi.css';

export const KAYIT_IZI_BASLIGI = 'Açan / düzenleyen';
const KISI_YOK = '—';

type Iz = KayitIzi['acan'];
const bos = (iz: Iz | null): boolean => iz === null || (iz.ad === null && iz.zaman === null);
const tamMetin = (ne: string, iz: Iz): string => `${ne}: ${iz.ad ?? KISI_YOK}${iz.zaman === null ? '' : `, ${tarihSaatMetni(iz.zaman)}`}`;

// Bu yılın kaydında gün ve saat, eski yılda yılıyla tarih: geçen yılın kaydı bu yılınki gibi okunmasın.
const kisaZaman = (iso: string): string => {
  const an = Date.parse(iso);
  const buYil = Number.isNaN(an) || tesisSaati(an).slice(0, 4) === tesisSaati(Date.now()).slice(0, 4);
  return buYil ? zamanMetni(iso) : tarihSaatMetni(iso).slice(0, 10);
};

function izMetni(iz: KayitIzi): string {
  const parcalar = [bos(iz.acan) ? null : tamMetin('Açan', iz.acan), iz.duzenleyen === null || bos(iz.duzenleyen) ? null : tamMetin('Düzenleyen', iz.duzenleyen)];
  return parcalar.filter((p) => p !== null).join('; ');
}

function Satir({ ne, simge, iz }: { ne: string; simge: SimgeAdi; iz: Iz }) {
  return (
    <span className="tc-kayit-izi-satir" title={tamMetin(ne, iz)}>
      <Simge ad={simge} boyut="k" />
      <span className="tc-gizli-etiket">{ne}: </span>
      <span className="tc-kayit-izi-ad">{iz.ad ?? KISI_YOK}</span>
      {iz.zaman !== null && <span className="tc-kayit-izi-zaman">{kisaZaman(iz.zaman)}</span>}
    </span>
  );
}

export function KayitIziHucresi({ iz }: { iz: KayitIzi | null | undefined }) {
  if (!iz || izMetni(iz) === '') return <>{KISI_YOK}</>;
  return (
    <span className="tc-kayit-izi">
      {!bos(iz.acan) && <Satir ne="Açan" simge="user" iz={iz.acan} />}
      {iz.duzenleyen !== null && !bos(iz.duzenleyen) && <Satir ne="Düzenleyen" simge="edit" iz={iz.duzenleyen} />}
    </span>
  );
}

// Her listede aynı sütun: kaydı açan üstte, son düzenleyen altta. Sıralama son dokunulan zamana göredir (tarayıcıda sıralanan
// tabloda kendiliğinden). Telefonda kompakt kartta çizilmez; öteki kartta tam satırdır.
export function kayitIziSutunu<S>(izi: (satir: S) => KayitIzi | null | undefined): Sutun<S> {
  return {
    anahtar: 'kayitIzi',
    baslik: KAYIT_IZI_BASLIGI,
    kartTamSatir: true,
    hucre: (s) => <KayitIziHucresi iz={izi(s)} />,
    csv: (s) => { const iz = izi(s); return iz ? izMetni(iz) : ''; },
    siraDegeri: (s) => { const iz = izi(s); const z = iz?.duzenleyen?.zaman ?? iz?.acan.zaman ?? null; return z === null ? null : Date.parse(z); },
  };
}

export const ONAYLAYAN_BASLIGI = 'Onaylayan';
const onayMetni = (o: KayitOnayi): string => [
  `${o.ad}${o.vekaleten === null ? '' : ` (vekaleten ${o.vekaleten} adına)`}`, o.zaman === null ? null : tarihSaatMetni(o.zaman), o.ne,
].filter((p) => p !== null).join(', ');

function OnayYazisi({ onay }: { onay: KayitOnayi }) {
  return (
    <>
      <span className="tc-kayit-izi-tam">{onay.ad}</span>
      {onay.zaman !== null && <span className="tc-kayit-izi-zaman">{kisaZaman(onay.zaman)}</span>}
    </>
  );
}

// Fareyle üzerine gelince açılır, ayrılınca kapanır; dokununca ya da klavyeyle basınca açık kalır. Basış satırın tıklamasına geçmez.
function BalonluOnay({ onaylar, son }: { onaylar: readonly KayitOnayi[]; son: KayitOnayi }) {
  const [hal, halYaz] = useState<'kapali' | 'uzerinde' | 'acik'>('kapali');
  const kapat = () => { halYaz('kapali'); };
  return (
    <BalonluDugme
      acik={hal !== 'kapali'} odakli={hal === 'acik'} kapat={kapat} baslik="Onaylayanlar"
      ayrinti={<ul className="tc-kayit-izi-onaylar">{onaylar.map((o, i) => <li key={i}>{onayMetni(o)}</li>)}</ul>}
      dugme={(capa) => (
        <button
          ref={capa} type="button" className="tc-kayit-izi tc-kayit-izi-dugme" aria-haspopup="dialog" aria-expanded={hal === 'acik'}
          aria-label={`${ONAYLAYAN_BASLIGI}: ${onayMetni(son)}${onaylar.length > 1 ? `. ${String(onaylar.length)} onayın hepsi` : ''}`}
          onClick={(o) => { o.stopPropagation(); halYaz((h) => (h === 'acik' ? 'kapali' : 'acik')); }}
          onPointerEnter={(o) => { if (o.pointerType === 'mouse') halYaz((h) => (h === 'kapali' ? 'uzerinde' : h)); }}
          onPointerLeave={() => { halYaz((h) => (h === 'uzerinde' ? 'kapali' : h)); }}
        >
          <OnayYazisi onay={son} />
        </button>
      )}
    />
  );
}

// Yalnız son onaylayan; kayıtta birden çok onay varsa hepsi balonda. Vekaleten verilen tek onayda da balon açılır: kimin adına verildiği
// yalnız ipucunda kalsa dokunmatikte görünmezdi.
export function OnaylayanHucresi({ onaylar }: { onaylar: readonly KayitOnayi[] | null | undefined }) {
  const son = onaylar?.[0];
  if (onaylar == null || son === undefined) return <>{KISI_YOK}</>;
  if (onaylar.length > 1 || son.vekaleten !== null) return <BalonluOnay onaylar={onaylar} son={son} />;
  return <span className="tc-kayit-izi" title={`${ONAYLAYAN_BASLIGI}: ${onayMetni(son)}`}><OnayYazisi onay={son} /></span>;
}

// "Açan / düzenleyen"in sağında durur. Süzgeç ve sıralama hücredeki ada göredir; telefonda kartta çizilmez, kaydın ayrıntısında yazar.
export function onaylayanSutunu<S>(onaylari: (satir: S) => readonly KayitOnayi[] | null | undefined): Sutun<S> {
  const son = (s: S): KayitOnayi | undefined => onaylari(s)?.[0];
  return {
    anahtar: 'onaylayan',
    baslik: ONAYLAYAN_BASLIGI,
    kartta: false,
    hucre: (s) => <OnaylayanHucresi onaylar={onaylari(s)} />,
    csv: (s) => { const o = son(s); return o === undefined ? '' : onayMetni(o); },
    suzgecMetni: (s) => son(s)?.ad ?? '',
    siraDegeri: (s) => son(s)?.ad ?? null,
  };
}
