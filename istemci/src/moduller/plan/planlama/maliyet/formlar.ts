import type { PlanlamaCalismasi, PlanVerisi } from '../tipler.ts';
import { gunNo, isoGun, kalemTutari, maliyetSistemi, MS_ANAHTAR, sayi, tl, vardiyalar, vardiyaSaati, ekMesailer, normalVardiyadaMi, ekMesaiTezgahiMi, EK_MESAI_KISIYE_YOK, O_GUN_VARDIYA_YOK, type TezgahGideri } from './kurallar.ts';
import { degisti, metinYaz, sayiAl, type Degerler, type FormTanimi } from './ortak.tsx';
import { kalemYaz, tezGiderYaz, type Yaz } from './yazmalar.ts';
import { ufukGunu } from '../ufuk-olcegi.ts';

export type { Yaz } from './yazmalar.ts';

// Görünümlerin adımlı formları: bugünkü sayfanın formlarıyla aynı alan, sınır ve denetim (zz25-sade-maliyet, zz25-sade-plan).
// Kayıt alan başına bir değişiklik olarak çalışmaya gider (zz25 formlarının alan döngüsü; her alanın kendi "Geri al"ı); yetki görünümde süzülür (para formları finans.maliyet-oku, hepsi plan.yaz, 223 a).

const DEGISMEDI = 'Hiçbir şey değişmedi.';
const alanAyni = (eski: Record<string, unknown>, d: Degerler, k: readonly string[]): boolean => k.every((a) => !degisti(eski[a], d[a]));

// ---------- Genel gider ----------
const grupSecenek = (D: PlanVerisi) => [{ deger: '*', baslik: 'Bütün atölye' }, ...[...new Set(D.tezgahlar.map((t) => t.grup ?? ''))].filter(Boolean).map((g) => ({ deger: g, baslik: g }))];
const anahtarSecenek = MS_ANAHTAR.map(([k, a]) => ({ deger: k, baslik: a }));
export const amortismanEksik = (D: PlanVerisi): string[] => {
  const M = maliyetSistemi(D);
  return D.tezgahlar.filter((t) => { const x = M.tez[t.id]; return !(x && x.bedel !== null && x.bedel > 0 && x.omur !== null && x.omur > 0); }).map((t) => t.id);
};

export function kalemDegisFormu(D: PlanVerisi, yaz: Yaz): FormTanimi | null {
  const M = maliyetSistemi(D);
  if (!M.kalemler.length) return null;
  const kal = (id: string | undefined) => M.kalemler.find((z) => z.id === id);
  const hesap = (id: string | undefined) => { const k = kal(id); return Boolean(k && k.tur === 'personel' && k.aylik === null); };
  return {
    id: 'kalemdegis', ad: 'Gider kalemini değiştir', simge: 'edit', ne: 'Tutar, paylaşım ölçüsü ya da hangi tezgâhlara yazıldığı.',
    alanlar: (d) => [
      { k: 'kal', ad: 'Kalem', tur: 'secim', zorunlu: true, secenek: M.kalemler.map((z) => ({ deger: z.id, baslik: `${z.ad} · ${tl(kalemTutari(z))}/ay` })) },
      { k: 'ad', ad: 'Kalem adı', tur: 'metin', zorunlu: true },
      ...(hesap(d.kal) ? [] : [{ k: 'aylik', ad: 'Aylık tutar (TL)', tur: 'sayi' as const, min: 0, ipucu: 'Boş: tutar yok' }]),
      { k: 'anahtar', ad: 'Paylaşım ölçüsü', tur: 'secim', zorunlu: true, secenek: anahtarSecenek },
      { k: 'kapsam', ad: 'Hangi tezgâhlara', tur: 'secim', zorunlu: true, secenek: grupSecenek(D), ipucu: 'Bir grubun kendi gideri yalnız o gruba yazılır' },
    ],
    adimlar: [{ ad: 'Hangi kalem', k: ['kal'] }, { ad: 'Ad ve tutar', ne: 'Dolaylı personel kaleminin tutarı kişilerden hesaplanır.', k: ['ad', 'aylik'] }, { ad: 'Paylaşım', k: ['anahtar', 'kapsam'] }],
    ilk: (): Degerler => ({ kal: M.kalemler[0]?.id ?? '' }),
    ileri: (d, i) => { const k = kal(d.kal); return i === 0 && k ? { ...d, ad: k.ad, aylik: metinYaz(k.aylik), anahtar: k.anahtar, kapsam: k.kapsam || '*' } : d; },
    kontrol: (d, i) => {
      if (i !== -1) return null;
      const k = kal(d.kal); if (!k) return null;
      const kap = d.kapsam === '*' ? '' : d.kapsam ?? '';
      return k.ad === (d.ad ?? '').trim() && (hesap(d.kal) || !degisti(k.aylik, d.aylik)) && k.anahtar === d.anahtar && k.kapsam === kap ? DEGISMEDI : null;
    },
    sonuc: 'tezgâhların saatlik genel gideri yeniden hesaplanır.',
    kaydet: (d) => {
      const k = kal(d.kal); if (!k) return false;
      const ad = (d.ad ?? '').trim(); const kap = d.kapsam === '*' ? '' : d.kapsam ?? '';
      let ok = false;
      if (ad && ad !== k.ad) ok = kalemYaz(yaz, D, k.id, 'ad', ad) || ok;
      if (!hesap(d.kal) && degisti(k.aylik, d.aylik)) ok = kalemYaz(yaz, D, k.id, 'aylik', sayiAl(d, 'aylik')) || ok;
      if (d.anahtar && d.anahtar !== k.anahtar) ok = kalemYaz(yaz, D, k.id, 'anahtar', d.anahtar) || ok;
      if (kap !== k.kapsam) ok = kalemYaz(yaz, D, k.id, 'kapsam', kap) || ok;
      return ok;
    },
    bitti: (d) => `${(d.ad ?? '').trim()} güncellendi`,
  };
}

function tezGiderFormu(D: PlanVerisi, yaz: Yaz, s: { id: string; ad: string; simge: 'cpu' | 'gauge'; ne: string; k: (keyof TezgahGideri)[]; adimlar: FormTanimi['adimlar']; ilkTez: string | undefined; ozet: (x: TezgahGideri | undefined) => string; alan: FormTanimi['alanlar']; sonuc: string; bitti: (d: Degerler) => string }): FormTanimi {
  const M = maliyetSistemi(D);
  return {
    id: s.id, ad: s.ad, simge: s.simge, ne: s.ne,
    alanlar: (d) => [
      { k: 'tez', ad: 'Tezgâh', tur: 'secim', zorunlu: true, secenek: D.tezgahlar.map((t) => ({ deger: t.id, baslik: `${t.id} · ${t.ad ?? ''} · ${s.ozet(M.tez[t.id])}` })) },
      ...s.alan(d),
    ],
    adimlar: s.adimlar,
    ilk: (): Degerler => (s.ilkTez ? { tez: s.ilkTez } : {}),
    ileri: (d, i) => { if (i !== 0) return d; const x = M.tez[d.tez ?? '']; return { ...d, ...Object.fromEntries(s.k.map((k) => [k, metinYaz(x?.[k])])) }; },
    kontrol: (d, i) => {
      if (i !== s.adimlar.length - 1 && i !== -1) return null;
      const x = M.tez[d.tez ?? ''];
      return alanAyni((x ?? {}) as unknown as Record<string, unknown>, d, s.k) ? DEGISMEDI : null;
    },
    sonuc: s.sonuc,
    kaydet: (d) => {
      const id = d.tez ?? ''; if (!D.tezgahlar.some((t) => t.id === id)) return false;
      let ok = false;
      for (const k of s.k) if (degisti(M.tez[id]?.[k], d[k])) ok = tezGiderYaz(yaz, D, id, k, sayiAl(d, k)) || ok;
      return ok;
    },
    bitti: s.bitti,
  };
}

export function amortFormu(D: PlanVerisi, yaz: Yaz, tez?: string): FormTanimi {
  return tezGiderFormu(D, yaz, {
    id: 'amort', ad: 'Tezgâh amortismanı', simge: 'cpu', ne: 'Alış bedeli, kaç yıl kullanılacağı ve hurda değeri.', k: ['bedel', 'omur', 'hurda'],
    adimlar: [{ ad: 'Hangi tezgâh', k: ['tez'] }, { ad: 'Bedel ve ömür', ne: 'Şimdiki değerler dolu geldi.', k: ['bedel', 'omur', 'hurda'] }],
    ilkTez: tez ?? amortismanEksik(D)[0],
    ozet: (x) => (x && x.bedel !== null && x.bedel > 0 && x.omur !== null && x.omur > 0 ? `${tl(x.bedel)}, ${sayi(x.omur, 0)} yıl` : 'bilgi eksik'),
    alan: () => [
      { k: 'bedel', ad: 'Alış bedeli (TL)', tur: 'sayi', min: 0, zorunlu: true },
      { k: 'omur', ad: 'Kullanım ömrü (yıl)', tur: 'sayi', min: 1, max: 50, zorunlu: true },
      { k: 'hurda', ad: 'Hurda değeri (alış bedelinin %)', tur: 'sayi', min: 0, max: 100, ipucu: 'Ömür sonunda satılırsa getireceği' },
    ],
    sonuc: 'tezgâhın aylık amortismanı ve saatlik genel gideri yeniden hesaplanır.',
    bitti: (d) => { const b = sayiAl(d, 'bedel') ?? 0, o = sayiAl(d, 'omur') ?? 0, h = sayiAl(d, 'hurda') ?? 0; return `${d.tez ?? ''} amortismanı ayda ${o > 0 ? tl((b * (1 - h / 100)) / (o * 12)) : '—'}`; },
  });
}

export function tezBilgiFormu(D: PlanVerisi, yaz: Yaz, tez?: string): FormTanimi {
  const M = maliyetSistemi(D);
  return tezGiderFormu(D, yaz, {
    id: 'tezbilgi', ad: 'Tezgâh enerji, alan, takım ve bakım', simge: 'gauge', ne: 'Saat ücreti önerisi ve gider paylaşımı için.', k: ['kw', 'yuk', 'alan', 'sarf', 'bakim'],
    adimlar: [{ ad: 'Hangi tezgâh', k: ['tez'] }, { ad: 'Enerji ve alan', ne: 'Şimdiki değerler dolu geldi.', k: ['kw', 'yuk', 'alan'] }, { ad: 'Saatlik gider', k: ['sarf', 'bakim'] }],
    ilkTez: tez ?? D.tezgahlar.find((t) => !((M.tez[t.id]?.kw ?? 0) > 0))?.id,
    ozet: (x) => (x && x.kw !== null && x.kw > 0 ? `${sayi(x.kw, 1)} kW` : 'güç yok'),
    alan: () => [
      { k: 'kw', ad: 'Kurulu güç (kW)', tur: 'sayi', min: 0 },
      { k: 'yuk', ad: 'Ortalama yük oranı', tur: 'sayi', min: 0, max: 1, ipucu: '0 ile 1 arası; 0,6: gücün %60’ını çeker' },
      { k: 'alan', ad: 'Kapladığı alan (m²)', tur: 'sayi', min: 0 },
      { k: 'sarf', ad: 'Takım ve sarf (TL/sa)', tur: 'sayi', min: 0 },
      { k: 'bakim', ad: 'Bakım (TL/sa)', tur: 'sayi', min: 0 },
    ],
    sonuc: 'enerji gideri, gider paylaşımı ve önerilen saat ücreti yeniden hesaplanır.',
    bitti: (d) => `${d.tez ?? ''} bilgileri kaydedildi`,
  });
}

// ---------- Ek mesai ----------
export function ekMesaiFormu(c: PlanlamaCalismasi, yaz: Yaz, gun0: number): FormTanimi {
  const D = c.D;
  // Vardiyalar seçili günün düzenindendir.
  const gunu = (d: Degerler): number => gunNo(D, d.gun ?? '') ?? gun0;
  return {
    id: 'ekle', ad: 'Ek mesai ekle', simge: 'plus', ne: 'Bir tezgâha belli bir gün ek vardiya açar.',
    alanlar: (d) => [
      { k: 'm', ad: 'Tezgâh', tur: 'secim', zorunlu: true, secenek: D.tezgahlar.filter((t) => ekMesaiTezgahiMi(t.id)).map((t) => ({ deger: t.id, baslik: `${t.id} · ${t.ad ?? ''}` })) },
      { k: 'gun', ad: 'Gün', tur: 'tarih', zorunlu: true },
      { k: 'vardiya', ad: 'Vardiya', tur: 'secim', zorunlu: true, secenek: vardiyalar(D, gunu(d)).map((v) => ({ deger: v.id, baslik: `${v.id} · ${v.bas}-${v.bit} (${sayi(vardiyaSaati(D, v.id, gunu(d)), 1)} sa)` })) },
    ],
    adimlar: [{ ad: 'Hangi tezgâh', k: ['m'] }, { ad: 'Ne zaman', ne: 'Ek vardiya o gün seçilen vardiyada tezgâhı, bir operatörü ve bir ayarcıyı açar.', k: ['gun', 'vardiya'] }],
    ilk: (): Degerler => ({ gun: isoGun(D, gun0 + 5), vardiya: vardiyalar(D, gun0 + 5)[0]?.id ?? '' }),
    kontrol: (d, i) => {
      if (d.m && !ekMesaiTezgahiMi(d.m)) return EK_MESAI_KISIYE_YOK;
      if (i === 0) return null;
      const g = gunNo(D, d.gun ?? '');
      if (g === null || g < 0 || g >= ufukGunu()) return 'Gün plan ufku içinde olmalı.';
      if (ekMesailer(c).some((e) => e.m === d.m && e.gun === g && e.vardiya === d.vardiya)) return 'Bu ek mesai zaten var.';
      if (d.vardiya && !vardiyalar(D, g).some((v) => v.id === d.vardiya)) return O_GUN_VARDIYA_YOK;
      return d.m && d.vardiya && normalVardiyadaMi(c, d.m, g, d.vardiya) ? 'Tezgâh o gün bu vardiyada zaten çalışıyor; ek mesai yalnız kapalı vardiyaya açılır.' : null;
    },
    sonuc: 'ek vardiya listeye "Elle girildi" olarak eklenir; plan yeniden kurulunca kullanılır.',
    kaydet: (d) => {
      const g = gunNo(D, d.gun ?? '');
      if (g === null || !d.m || !d.vardiya) return false;
      return yaz('Ek mesai eklendi', `${d.m} ${d.gun ?? ''} ${d.vardiya}`, (t) => { t.ekMesai = [...t.ekMesai, { m: d.m, gun: g, vardiya: d.vardiya }]; });
    },
    bitti: (d) => `${d.m ?? ''} için ${d.gun ?? ''} ${d.vardiya ?? ''} ek vardiyası eklendi`,
  };
}
