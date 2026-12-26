import type { KayitIzi } from '#paylasilan/kayit-izi.ts';
import { tesisSaati } from '#paylasilan/tesis-zamani.ts';
import type { SimgeAdi } from '../tasarim/simgeler.ts';
import { tarihSaatMetni, zamanMetni } from '../veri/zaman-metni.ts';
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
