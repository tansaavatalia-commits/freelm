# Studio BROD - modelli di voce RVC per ogni artista (Applio), GPU Kaggle.
# Input: dataset brod-voci (emir.wav, lejla.wav, rade.wav, sinovi.wav, dragan.wav = voci delle canzoni pubblicate)
# Output: /kaggle/working/models/<artista>.pth + <artista>.index
import glob, os, re, shutil, subprocess, sys

def sh(cmd, check=True):
    print("$", cmd, flush=True)
    r = subprocess.run(cmd, shell=True, text=True, capture_output=True)
    print(r.stdout[-3000:], r.stderr[-3000:], flush=True)
    if check and r.returncode:
        raise SystemExit(f"FAILED: {cmd}")
    return r

sh("nvidia-smi")
os.chdir("/kaggle/working")
if not os.path.exists("Applio/core.py"):
    sh("git clone --depth 1 https://github.com/IAHispano/Applio.git")
os.chdir("Applio")
sh("pip install -q -r requirements.txt", check=False)

def opts(sub):
    """{opzione: metavar o None se è un interruttore} da `core.py <sub> --help` (Applio usa click)"""
    r = sh(f"python core.py {sub} --help", check=False)
    out = {}
    for name, meta in re.findall(r"--([a-z0-9_-]+)(?:[ =]([A-Z\[][^\s]*))?", r.stdout + r.stderr):
        out.setdefault(name, meta or None)
    return out

def run(sub, check=True, **kw):
    ok = opts(sub)
    args = []
    for k, v in kw.items():
        name = k if k in ok else k.replace("_", "-") if k.replace("_", "-") in ok else None
        if not name:
            print(f"(opzione {k} non prevista da {sub}, saltata)", flush=True)
        elif ok[name] is None:            # interruttore: si scrive solo se vero
            if str(v) == "True":
                args.append(f"--{name}")
        else:
            args.append(f"--{name} {v}")
    sh(f"python core.py {sub} {' '.join(args)}", check=check)

run("prerequisites", check=False, models="True", pretraineds_hifigan="True", pretraineds_v2_f0="True", exe="False")
wavs = sorted(glob.glob("/kaggle/input/**/*.wav", recursive=True))
print("VOCI TROVATE:", wavs, flush=True)
if not wavs:
    raise SystemExit("Nessuna voce trovata: aggiungi il dataset brod-voci al notebook (Add Input)")
os.makedirs("/kaggle/working/models", exist_ok=True)
for wav in wavs:
    name = os.path.splitext(os.path.basename(wav))[0]
    if os.path.exists(f"/kaggle/working/models/{name}.pth"):   # ripresa: già fatto in una sessione precedente
        print("GIA_PRONTO", name, flush=True); continue
    ds = f"/kaggle/working/ds_{name}"; os.makedirs(ds, exist_ok=True); shutil.copy(wav, ds)
    run("preprocess", model_name=name, dataset_path=ds, sample_rate=40000, cpu_cores=4, cut_preprocess="Automatic",
        process_effects="False", noise_reduction="False", normalization_mode="none")
    run("extract", model_name=name, f0_method="rmvpe", sample_rate=40000, cpu_cores=4, gpu=0, embedder_model="contentvec",
        include_mutes=2)
    run("train", model_name=name, save_every_epoch=50, total_epoch=200, sample_rate=40000, batch_size=8, gpu=0,
        pretrained="True", save_only_latest="True", save_every_weights="False", overtraining_detector="False",
        vocoder="HiFi-GAN")
    run("index", model_name=name, index_algorithm="Auto")
    pth = sorted(glob.glob(f"logs/{name}/{name}*.pth"), key=os.path.getmtime)
    idx = glob.glob(f"logs/{name}/*.index")
    if pth:
        shutil.copy(pth[-1], f"/kaggle/working/models/{name}.pth")
    if idx:
        shutil.copy([i for i in idx if "added" in i][0] if any("added" in i for i in idx) else idx[0],
                    f"/kaggle/working/models/{name}.index")
    print("MODEL_OK", name, flush=True)
for d in glob.glob("/kaggle/working/ds_*"):
    shutil.rmtree(d, ignore_errors=True)
shutil.make_archive("/kaggle/working/voci_brod", "zip", "/kaggle/working/models")
print("MODELLI:", sorted(os.listdir("/kaggle/working/models")))
print("ALL_MODELS_DONE", flush=True)
