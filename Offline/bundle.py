from pathlib import Path
import base64,html,subprocess,hashlib,tarfile
root=Path(__file__).resolve().parent
build=root.parent/'.build'
build.mkdir(exist_ok=True)
archive=build/'mb.tgz'
if not archive.exists():
    subprocess.run(['curl','-fsSL','--retry','2','https://registry.npmjs.org/mediabunny/-/mediabunny-1.66.8.tgz','-o',str(archive)],check=True)
digest=base64.b64encode(hashlib.sha512(archive.read_bytes()).digest()).decode()
if digest!='/1FZuI/nWLOxvDSNTyTh5dYaVenQvAzfBm3c+jkVCiaPeuR1rSoEKS5plM8l8cJxp2TLD3BhNNtYVp4lHkh4Og==': raise ValueError('Mediabunny 校验失败')
go=Path(subprocess.check_output(['go','env','GOROOT'],text=True).strip())
with tarfile.open(archive) as tar:
    lib=tar.extractfile('package/dist/bundles/mediabunny.min.cjs').read().decode()
    license=tar.extractfile('package/LICENSE').read().decode()
(build/'test-media.cjs').write_bytes(lib.encode('utf-8'))
out=(root/'page.html').read_text(encoding='utf-8')
for key,val in {
'__PINPIAN_LICENSE__':html.escape((root.parent/'LICENSE').read_text(encoding='utf-8')),
'__GO_LICENSE__':html.escape((go/'LICENSE').read_text(encoding='utf-8')),
'__MB_LICENSE__':html.escape(license),
'__BUNNY__':lib,'__RUNTIME__':(go/'lib/wasm/wasm_exec.js').read_text(encoding='utf-8'),
'__EXPORT__':(root/'export.js').read_text(encoding='utf-8'),'__EDITOR__':(root/'editor.js').read_text(encoding='utf-8'),
'__PIPELINE__':(root/'pipeline.js').read_text(encoding='utf-8'),
'__CROP__':(root/'crop.js').read_text(encoding='utf-8'),
'__PREVIEW__':(root/'preview.js').read_text(encoding='utf-8'),
'__STICKERS__':(root/'stickers.js').read_text(encoding='utf-8'),
'__LIBRARY__':(root/'library.js').read_text(encoding='utf-8'),
'__WASM__':base64.b64encode((build/'editor.wasm').read_bytes()).decode()
}.items():
    assert key in out
    out=out.replace(key,val)
(root/'launcher/editor.html').write_bytes(out.encode('utf-8'))
(root.parent/'拼片-Go离线版.html').write_bytes(out.encode('utf-8'))
