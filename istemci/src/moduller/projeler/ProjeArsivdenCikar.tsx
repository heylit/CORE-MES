import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { Proje, ProjeArsivdenCikarGovdesi } from '#paylasilan/sozlesme/projeler.ts';
import { Dugme } from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { anahtarlar } from './anahtarlar.ts';

// 4612 a (D3c): silinen tekliften arşive giden proje geri alınır. Geri alınabilir olduğundan onay penceresi sorulmaz.
export function ProjeArsivdenCikar({ proje }: { proje: Proje }) {
  const istemci = useQueryClient();
  const komut = useMutation({
    mutationFn: () => api.post<Proje>(`/projeler/${proje.id}/arsivden-cikar`, { surum: proje.surum } satisfies ProjeArsivdenCikarGovdesi),
    onSuccess: async () => { await istemci.invalidateQueries({ queryKey: anahtarlar.kok }); },
  });
  return (
    <>
      <Dugme simge="rotate" yukleniyor={komut.isPending} onClick={() => { komut.mutate(); }}>Arşivden çıkar</Dugme>
      {komut.isError && <p className="tc-prj-hata" role="alert">{hataIletisi(komut.error, 'Proje arşivden çıkarılamadı')}</p>}
    </>
  );
}
