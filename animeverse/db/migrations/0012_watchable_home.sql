-- La home mostra solo ciò che si può guardare: le uscite future restano nel calendario e nel catalogo, e «Ultime uscite» ripeteva le novità.
update home_sections set is_enabled=false where key in ('upcoming','latest');
