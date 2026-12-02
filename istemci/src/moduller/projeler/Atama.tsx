import { useQuery } from '@tanstack/react-query';
import type { KisiSecenekleriCevabi, RolSecenekleriCevabi } from '#paylasilan/sozlesme/projeler.ts';
import { Girdi, Secim, type Secenek } from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { anahtarlar } from './anahtarlar.ts';

// 3269: yapan, kontrol eden ve yedeği kişi ya da roldür. Seçici tek alanda ikisini verir: "k:<id>" kişi, "r:<id>" rol.
export interface Atama { kisiId: number | null; rolId: number | null }
export const atamaDegeri = (a: Atama): string => (a.kisiId !== null ? `k:${a.kisiId}` : a.rolId !== null ? `r:${a.rolId}` : '');
export function atamaCoz(deger: string): Atama {
  const [tur, id] = deger.split(':');
  if (id === undefined || id === '') return { kisiId: null, rolId: null };
  return tur === 'k' ? { kisiId: Number(id), rolId: null } : { kisiId: null, rolId: Number(id) };
}

export function useAtamaSecenekleri(): { secenekler: Secenek[]; hata: string | undefined } {
  const kisiler = useQuery({ queryKey: anahtarlar.sorumlular, queryFn: () => api.get<KisiSecenekleriCevabi>('/projeler/sorumlu-secenekleri') });
  const roller = useQuery({ queryKey: anahtarlar.roller, queryFn: () => api.get<RolSecenekleriCevabi>('/projeler/rol-secenekleri') });
  // Kişiler önce ve "Kişi:" önekiyle: rol satırlarının arasında kişi seçeneği gözden kaçıyordu.
  const secenekler = [
    ...(kisiler.data?.kisiler ?? []).map((k) => ({ deger: `k:${k.id}`, baslik: `Kişi: ${k.ad}` })),
    ...(roller.data?.roller ?? []).map((r) => ({ deger: `r:${r.id}`, baslik: `Rol: ${r.ad}` })),
  ];
  const hata = kisiler.isError || roller.isError ? hataIletisi(kisiler.error ?? roller.error, 'Kişi ve roller alınamadı') : undefined;
  return { secenekler, hata };
}

// Yapan alanının ipucu: kişi seçimi rol seçimiyle aynı listede, açıkça söylenir.
export const YAPAN_IPUCU = 'Kişi seçersen görev doğrudan ona gider; rol seçersen roldeki biri üstlenir.';

// Seçili atama listede yoksa (pasif kişi gibi) adıyla eklenir; seçim kaybolmaz.
export function AtamaSecimi({ etiket, deger, ad, secenekler, hata, bos, ipucu, kilitli = false, degistir }: {
  etiket: string; deger: string; ad: string | null; secenekler: readonly Secenek[]; hata: string | undefined; bos: string; ipucu?: string;
  kilitli?: boolean; degistir: (deger: string) => void;
}) {
  const liste = deger !== '' && !secenekler.some((s) => s.deger === deger) ? [{ deger, baslik: ad ?? deger }, ...secenekler] : secenekler;
  return (
    <Secim
      etiket={etiket} value={deger} bosSecenek={bos} secenekler={liste} hata={hata} disabled={kilitli} {...(ipucu === undefined ? {} : { ipucu })}
      onChange={(e) => { degistir(e.target.value); }}
    />
  );
}

// 4141 a: yapan ve kontrol eden iki alandır: rol ve (isteğe bağlı) o rolden kişi. Kişi varsa görev kişiye gider; kişi geri çevirirse
// görev rolün havuzuna düşer. Kontrol eden kişi seçiliyse kontrolü yalnız o yapar. Değerler kimliğin metnidir; boş = seçilmedi.
export interface RolKisi { rol: string; kisi: string }
export const BOS_ROL_KISI: RolKisi = { rol: '', kisi: '' };
export const rolKisiDegeri = (kisiId: number | null, rolId: number | null): RolKisi => ({
  rol: rolId === null ? '' : String(rolId), kisi: kisiId === null ? '' : String(kisiId),
});
export const rolKisiCoz = (d: RolKisi): Atama => ({ kisiId: d.kisi === '' ? null : Number(d.kisi), rolId: d.rol === '' ? null : Number(d.rol) });
export const rolKisiBos = (d: RolKisi): boolean => d.rol === '' && d.kisi === '';
export interface RolKisiAdlari { rol: string | null; kisi: string | null }

interface RolKisiVerisi {
  roller: readonly { id: number; ad: string; kisiler: readonly number[] }[];
  kisiler: readonly { id: number; ad: string }[];
  hata: string | undefined;
}
export function useRolKisiSecenekleri(): RolKisiVerisi {
  const kisiler = useQuery({ queryKey: anahtarlar.sorumlular, queryFn: () => api.get<KisiSecenekleriCevabi>('/projeler/sorumlu-secenekleri') });
  const roller = useQuery({ queryKey: anahtarlar.roller, queryFn: () => api.get<RolSecenekleriCevabi>('/projeler/rol-secenekleri') });
  const hata = kisiler.isError || roller.isError ? hataIletisi(kisiler.error ?? roller.error, 'Kişi ve roller alınamadı') : undefined;
  return { roller: roller.data?.roller ?? [], kisiler: kisiler.data?.kisiler ?? [], hata };
}

// Rol seçiliyken kişi listesi o rolün kişileridir; rol değişince roldeki olmayan kişi boşalır. Seçili kişi ya da rol listede yoksa
// (pasif kişi gibi) adıyla eklenir; seçim kaybolmaz.
export function rolKisiSecenekleri(veri: RolKisiVerisi, deger: RolKisi, adlar: RolKisiAdlari): { roller: Secenek[]; kisiler: Secenek[] } {
  const rol = veri.roller.find((r) => String(r.id) === deger.rol);
  const uygun = rol === undefined ? veri.kisiler : veri.kisiler.filter((k) => rol.kisiler.includes(k.id));
  const kisiler: Secenek[] = uygun.map((k) => ({ deger: String(k.id), baslik: k.ad }));
  const roller: Secenek[] = veri.roller.map((r) => ({ deger: String(r.id), baslik: r.ad }));
  if (deger.kisi !== '' && !kisiler.some((k) => k.deger === deger.kisi)) kisiler.unshift({ deger: deger.kisi, baslik: adlar.kisi ?? deger.kisi });
  if (deger.rol !== '' && !roller.some((r) => r.deger === deger.rol)) roller.unshift({ deger: deger.rol, baslik: adlar.rol ?? deger.rol });
  return { roller, kisiler };
}

export function rolDegisti(veri: RolKisiVerisi, onceki: RolKisi, rol: string): RolKisi {
  const r = veri.roller.find((x) => String(x.id) === rol);
  const kalir = onceki.kisi === '' || r === undefined || r.kisiler.includes(Number(onceki.kisi));
  return { rol, kisi: kalir ? onceki.kisi : '' };
}

// Seçimin sonucu tek cümle: kişiye mi, rolün havuzuna mı gider.
export function rolKisiSonucu(
  tur: 'yapan' | 'kontrol', d: RolKisi, ad: { rol: string | undefined; kisi: string | undefined }, kabulGun: number | null = null,
): string | null {
  if (rolKisiBos(d)) return null;
  if (tur === 'yapan') {
    if (d.kisi === '') return `${ad.rol ?? 'Rol'} rolünden biri üstlenir.`;
    const kisi = `Görev kişiye gider: ${ad.kisi ?? 'seçilen kişi'}.`;
    if (d.rol === '') return kisi;
    const kosul = kabulGun === null ? 'Geri çevirirse' : `${String(kabulGun)} gün içinde başlatmazsa ya da geri çevirirse`;
    return `${kisi} ${kosul} ${ad.rol ?? 'rolün'} rolünün havuzuna düşer.`;
  }
  return d.kisi === '' ? `Kontrolü ${ad.rol ?? 'rol'} rolündeki herhangi biri onaylar.` : `Kontrolü yalnız ${ad.kisi ?? 'seçilen kişi'} onaylar.`;
}

// 4141: kabul süresi yalnız rol ve o rolden kişi birlikte seçiliyken anlamlıdır (sunucu da yalnız o durumda kabul eder).
export const kabulAcik = (d: RolKisi): boolean => d.rol !== '' && d.kisi !== '';
export function kabulGunCoz(d: RolKisi, gun: string): number | null {
  if (!kabulAcik(d) || gun.trim() === '') return null;
  return Number(gun);
}
export const kabulGunHatasi = (gun: string): string | undefined => {
  if (gun.trim() === '') return undefined;
  const n = Number(gun);
  return Number.isInteger(n) && n >= 1 && n <= 30 ? undefined : '1 ile 30 gün arasında olmalı.';
};

export function RolKisiSecimi({ tur, deger, adlar, veri, kilitli = false, kabul, degistir }: {
  tur: 'yapan' | 'kontrol'; deger: RolKisi; adlar: RolKisiAdlari; veri: RolKisiVerisi; kilitli?: boolean;
  kabul?: { gun: string; degistir: (gun: string) => void };
  degistir: (d: RolKisi) => void;
}) {
  const s = rolKisiSecenekleri(veri, deger, adlar);
  const yapan = tur === 'yapan';
  const sonuc = rolKisiSonucu(tur, deger, {
    rol: s.roller.find((r) => r.deger === deger.rol)?.baslik, kisi: s.kisiler.find((k) => k.deger === deger.kisi)?.baslik,
  }, kabul === undefined || kabulGunHatasi(kabul.gun) !== undefined ? null : kabulGunCoz(deger, kabul.gun));
  return (
    <>
      <Secim
        etiket={yapan ? 'Yapan rol' : 'Kontrol eden rol'} value={deger.rol} bosSecenek={yapan ? 'Rol yok' : 'Yok'} secenekler={s.roller}
        hata={veri.hata} disabled={kilitli} onChange={(e) => { degistir(rolDegisti(veri, deger, e.target.value)); }}
      />
      <Secim
        etiket={yapan ? 'Yapan kişi (isteğe bağlı)' : 'Kontrol eden kişi (isteğe bağlı)'} value={deger.kisi}
        bosSecenek={deger.rol === '' ? (yapan ? 'Atanmadı' : 'Yok') : 'Rolden herkes'} secenekler={s.kisiler} disabled={kilitli}
        {...(sonuc === null ? {} : { ipucu: sonuc })}
        onChange={(e) => { degistir({ ...deger, kisi: e.target.value }); }}
      />
      {yapan && kabul !== undefined && kabulAcik(deger) && (
        <Girdi
          etiket="Kabul süresi (gün)" type="number" inputMode="numeric" min={1} max={30} step={1} value={kabul.gun} disabled={kilitli}
          ipucu="1 ile 30 gün. Boş: süre yok, görev kişide bekler." hata={kabulGunHatasi(kabul.gun)}
          onChange={(e) => { kabul.degistir(e.target.value); }}
        />
      )}
    </>
  );
}
