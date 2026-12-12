// Kablolama kancası (4128): Proses'teki NC programları bu modüle kablolamayla bağlanır (proses üst kattadır, ADR 0006).
export { ncProgramCozucusuKaydet, type NcProgramCozucusu } from './deneme-servis.ts';
// Kablolama karşılığı (4400): OEE modülü geçişli makinelerin çalışma süresini bu çözücüden okur (oee bu modülden alt kattadır).
export { tezgahCalismaAraliklari } from './oee-gecisi.ts';
