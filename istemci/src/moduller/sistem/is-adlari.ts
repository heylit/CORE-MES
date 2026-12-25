import type { Ortam } from '#paylasilan/ortam.ts';

export { isAdi } from '#paylasilan/is-adlari.ts';

const ORTAM_ADLARI: Readonly<Record<Ortam, string>> = { gelistirme: 'Geliştirme', test: 'Test', canli: 'Canlı' };

export const ortamAdi = (ortam: Ortam): string => ORTAM_ADLARI[ortam];
