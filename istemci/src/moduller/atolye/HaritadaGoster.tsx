import { ATOLYE_YAZMA_ISLEMLERI } from '#paylasilan/islemler.ts';
import { GitBaglantisi } from '../../ortak/arayuz/index.ts';
import { useOturum } from '../../ortak/veri/oturum.ts';

export function useHaritayiGorur(): boolean {
  const islemler = useOturum().data?.islemler ?? [];
  return islemler.includes('sayfa.atolye') || ATOLYE_YAZMA_ISLEMLERI.some((i) => islemler.includes(i));
}

// 5415: yeri Fabrika Haritası'nda seçili ve çerçeveli açar. Haritayı göremeyen kişide bağlantı yoktur; yerin yazısını çağıran yazar.
export function HaritadaGoster({ yer, children = 'Haritada göster' }: { yer: { alanId: number } | { cikisIstasyonId: number }; children?: string }) {
  if (!useHaritayiGorur()) return null;
  return <GitBaglantisi to={`/atolye?oge=${'alanId' in yer ? `alan:${String(yer.alanId)}` : `cikis:${String(yer.cikisIstasyonId)}`}`}>{children}</GitBaglantisi>;
}
