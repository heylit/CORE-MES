import { useState, type ComponentProps } from 'react';
import { Dugme, Girdi, Pencere } from '../../../../ortak/arayuz/index.ts';
import { adSoyad, YOK } from '../bicim.ts';
import type { Personel } from '../tipler.ts';
import { ayMetni, sayi, type BordroAlani } from './kurallar.ts';
import type { BordroSonucu } from './motor-yuzu.ts';
import { HesapDokumu } from './parcalar.tsx';

const ALANLAR: readonly { alan: BordroAlani; etiket: string; adim: string }[] = [
  { alan: 'brut', etiket: 'Aylık brüt', adim: '0.01' },
  { alan: 'gun', etiket: 'Prim günü', adim: '1' },
  { alan: 'ek', etiket: 'Ek ödeme', adim: '0.01' },
  { alan: 'mesaiSaat', etiket: 'Fazla mesai (saat)', adim: '0.5' },
  { alan: 'tatilSaat', etiket: 'Tatil çalışması (saat)', adim: '0.5' },
  { alan: 'kesinti', etiket: 'Diğer kesinti', adim: '0.01' },
];
const EN_COK_GUN = 30;

interface Ozellikler {
  personel: Personel; sonuc: BordroSonucu; ay: string; departman: string; oranlar: ComponentProps<typeof HesapDokumu>['oranlar'];
  yazilir: boolean; eksikGunNedeni: string;
  degistir: (alan: BordroAlani, deger: string) => void; tamam: () => void; vazgec: () => void;
}

// Kişinin ayı: girişler ve pusula aynı pencerede, döküm yazdıkça yenilenir. Değerler yalnız Tamam ile tutulur; kayıt kesinleştirmeyledir.
export function KisiBordrosu({ personel, sonuc, ay, departman, oranlar, yazilir, eksikGunNedeni, degistir, tamam, vazgec }: Ozellikler) {
  // Yazılan metin olduğu gibi durur: motorun yuvarladığı değer yarım kalmış yazının üzerine yazılmasın.
  const [metinler, metinlerYaz] = useState<Partial<Record<BordroAlani, string>>>({});
  const degeri = (alan: BordroAlani) => String(Math.round(sayi(alan === 'gun' ? sonuc.gun : sonuc.inp[alan]) * 100) / 100);
  const hatasi = (alan: BordroAlani): string | undefined => {
    const v = metinler[alan];
    if (v === undefined) return undefined;
    if (sayi(v) < 0) return 'Eksi olamaz.';
    return alan === 'gun' && (sayi(v) > EN_COK_GUN || !Number.isInteger(sayi(v))) ? `0 ile ${EN_COK_GUN} arasında tam sayı yazın.` : undefined;
  };
  const hatali = ALANLAR.some((a) => hatasi(a.alan) !== undefined);
  return (
    <Pencere
      acik baslik={`${adSoyad(personel)}, ${ayMetni(ay)}`} tur="yan" kapat={vazgec}
      alt={yazilir
        ? <><Dugme onClick={vazgec}>Vazgeç</Dugme><Dugme tur="birincil" disabled={hatali} onClick={tamam}>Tamam</Dugme></>
        : <Dugme tur="birincil" onClick={vazgec}>Kapat</Dugme>}
    >
      <p className="tc-ikb-soluk">{`${[personel.pozisyon, departman].filter((x) => x && x !== YOK).join(', ') || YOK}. Sicil ${personel.sicilNo || YOK}.`}</p>
      <div className="tc-ikb-girisler">
        {ALANLAR.map((a) => (
          <Girdi
            key={a.alan} etiket={a.etiket} type="number" inputMode={a.alan === 'gun' ? 'numeric' : 'decimal'} step={a.adim} min={0} max={a.alan === 'gun' ? EN_COK_GUN : undefined}
            disabled={!yazilir} value={metinler[a.alan] ?? degeri(a.alan)} hata={hatasi(a.alan)}
            ipucu={a.alan === 'gun' && sonuc.gun < EN_COK_GUN && eksikGunNedeni ? eksikGunNedeni : undefined}
            onChange={(e) => { metinlerYaz({ ...metinler, [a.alan]: e.target.value }); degistir(a.alan, e.target.value); }}
          />
        ))}
      </div>
      <h3 className="tc-ikb-ara-baslik">Bordro pusulası</h3>
      <HesapDokumu a={sonuc} oranlar={oranlar} />
    </Pencere>
  );
}
