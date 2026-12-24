import { describe, expect, it } from 'vitest';
import type { BelgeDenetimiSatiri } from '#paylasilan/sozlesme/belge-denetimleri.ts';
import { ayir, belgeSonuGerekir, belgeSonuOner, bosKayit, durumRozeti, ekleGovdesi, formHatalari, kayitAdi, kayittanForm, sonrakiOneri, takvimOlaylari, turOnerileri } from './kurallar.ts';

const BUGUN = '2030-01-15';
const satir = (alan: Partial<BelgeDenetimiSatiri>): BelgeDenetimiSatiri => ({
  id: 1, belge: 'iso9001', tur: '1. gözetim', sonGun: false, ustId: null, baslangic: '2030-03-01', bitis: '2030-03-02', durum: 'planli',
  kurulus: null, aciklama: null, sonuc: null, iptalNedeni: null, surum: 1, ...alan,
});

describe('belge denetimi kuralları', () => {
  it('rozet: kalan gün, denetim günü, sonucu girilmeyen, geçen son gün', () => {
    const r = (alan: Partial<BelgeDenetimiSatiri>) => durumRozeti(satir(alan), BUGUN);
    expect(r({})).toEqual({ metin: '45 gün kaldı', ton: 'bilgi' });
    expect(r({ baslangic: '2030-02-14', bitis: '2030-02-14' })).toEqual({ metin: '30 gün kaldı', ton: 'uyari' });
    expect(r({ baslangic: '2030-01-14', bitis: BUGUN })).toEqual({ metin: 'Denetim günü', ton: 'uyari' });
    expect(r({ baslangic: '2030-01-10', bitis: '2030-01-14' })).toEqual({ metin: 'Sonuç girilmedi', ton: 'hata' });
    expect(r({ sonGun: true, baslangic: BUGUN, bitis: BUGUN }).metin).toBe('Son gün bugün');
    expect(r({ sonGun: true, baslangic: '2030-01-14', bitis: '2030-01-14' }).metin).toBe('Son günü geçti');
    expect(r({ durum: 'yapildi', baslangic: '2030-01-10', bitis: '2030-01-14' }).ton).toBe('tamam');
    expect(r({ durum: 'iptal', baslangic: '2030-01-10', bitis: '2030-01-14' }).ton).toBe('pasif');
  });

  it('sıradakiler yakından uzağa, kapananlar yeniden eskiye', () => {
    const l = [satir({ id: 1, baslangic: '2030-05-01' }), satir({ id: 2, baslangic: '2030-02-01' }), satir({ id: 3, durum: 'yapildi', baslangic: '2028-01-01' }), satir({ id: 4, durum: 'iptal', baslangic: '2029-01-01' })];
    expect(ayir(l).siradaki.map((d) => d.id)).toEqual([2, 1]);
    expect(ayir(l).kapanan.map((d) => d.id)).toEqual([4, 3]);
  });

  it('EYDEP belgeleri 15 gün önce istenir; ön değerlendirmede, son günde ve öteki belgelerde istenmez', () => {
    const ey = { ...bosKayit, belge: 'eydep' as const, tur: 'EYDEP saha değerlendirmesi', baslangic: '2030-06-20' };
    expect(belgeSonuOner(ey.baslangic)).toBe('2030-06-05');
    expect(belgeSonuGerekir(ey)).toBe(true);
    expect(belgeSonuGerekir({ ...ey, tur: 'Ön değerlendirme (iç / danışman)' })).toBe(false);
    expect(belgeSonuGerekir({ ...ey, cesit: 'sonGun' })).toBe(false);
    expect(belgeSonuGerekir({ ...ey, belge: 'as9100' })).toBe(false);
    expect(ekleGovdesi({ ...ey, belgeSonu: '2030-06-05' }, 'eydep', null).sonGunler).toEqual([{ tur: 'Belgelerin son teslim günü', tarih: '2030-06-05' }]);
    expect(ekleGovdesi({ ...ey, belgeSonu: '' }, 'eydep', null).sonGunler).toEqual([]);
  });

  it('boş bitiş tek gündür; son günün bitişi yazılmış olsa da başlangıçtır; boş metin null gider', () => {
    const f = { ...bosKayit, belge: 'iso9001' as const, tur: ' 1. gözetim ', baslangic: '2030-03-01', kurulus: '  ' };
    expect(ekleGovdesi(f, 'iso9001', null)).toMatchObject({ tur: '1. gözetim', bitis: '2030-03-01', kurulus: null, sonGun: false });
    expect(ekleGovdesi({ ...f, cesit: 'sonGun', bitis: '2030-03-09' }, 'iso9001', 4)).toMatchObject({ bitis: '2030-03-01', sonGun: true, ustId: 4 });
    expect(kayittanForm(satir({ bitis: '2030-03-01' })).bitis).toBe('');
    expect(formHatalari({ ...f, bitis: '2030-02-01' })).toEqual({ bitis: 'Bitiş tarihi başlangıçtan önce olamaz.' });
    expect(Object.keys(formHatalari(bosKayit))).toEqual(['belge', 'tur', 'baslangic']);
  });

  it('belge adı kayıt adında bir kez geçer', () => {
    expect(kayitAdi(satir({}))).toBe('ISO 9001 · 1. gözetim');
    expect(kayitAdi(satir({ belge: 'eydep', tur: 'EYDEP saha değerlendirmesi' }))).toBe('EYDEP saha değerlendirmesi');
  });

  it('iç denetim burada önerilmez; ISO 27001 öteki belgenin geçiş denetimini önermez', () => {
    for (const b of ['iso9001', 'as9100', 'iso27001', 'eydep'] as const) expect(turOnerileri(b, false).some((t) => t.startsWith('İç denetim')), b).toBe(false);
    expect(turOnerileri('iso27001', false)).toContain('1. gözetim');
    expect(turOnerileri('iso27001', false).some((t) => t.includes('geçiş'))).toBe(false);
  });

  it('sonraki denetim yalnız yapılmış denetimden ve sonrası planlanmamışken önerilir', () => {
    const biten = satir({ durum: 'yapildi', baslangic: '2029-12-01', bitis: '2029-12-02', kurulus: 'ORN Kuruluş' });
    expect(sonrakiOneri(biten, [biten])?.form).toMatchObject({ belge: 'iso9001', cesit: 'denetim', tur: '2. gözetim', baslangic: '2030-12-02', kurulus: 'ORN Kuruluş', belgeSonu: '' });
    expect(sonrakiOneri({ ...biten, belge: 'iso27001' }, [])?.form).toMatchObject({ belge: 'iso27001', tur: '2. gözetim' });
    expect(sonrakiOneri(satir({}), [])).toBeNull();
    expect(sonrakiOneri({ ...biten, sonGun: true }, [])).toBeNull();
    const plan = satir({ id: 2, baslangic: '2030-11-01', bitis: '2030-11-01' });
    expect(sonrakiOneri(biten, [biten, plan])).toBeNull();
    expect(sonrakiOneri(biten, [biten, { ...plan, belge: 'as9100' }, { ...plan, durum: 'iptal' }, { ...plan, sonGun: true }])).not.toBeNull();
    const ey = sonrakiOneri({ ...biten, belge: 'eydep', tur: 'Ön değerlendirme (iç / danışman)' }, []);
    expect(ey?.form.belgeSonu).toBe(belgeSonuOner(ey?.form.baslangic ?? ''));
  });

  it('takvim dosyasına yalnız planlı kayıtlar girer', () => {
    const l = [satir({ id: 1 }), satir({ id: 2, durum: 'yapildi' }), satir({ id: 3, durum: 'iptal' }), satir({ id: 4, sonGun: true })];
    expect(takvimOlaylari(l).map((o) => [o.kimlik, o.sonGun])).toEqual([['belge-1', false], ['belge-4', true]]);
  });
});
