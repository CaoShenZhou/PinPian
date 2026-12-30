"""Build the portable x64 and ARM64 ZIPs on Windows or macOS."""
import os
from pathlib import Path
import platform
import struct
import subprocess
import sys
import zipfile

ROOT = Path(__file__).resolve().parent
OFFLINE = ROOT / 'Offline'
BUILD = ROOT / '.build'
PAGE = '拼片-Go离线版.html'


def run(*args, cwd=OFFLINE, **env):
    subprocess.run(args, cwd=cwd, check=True, env={**os.environ, **env})


def package(arch, name, machine):
    dest = BUILD / 'Windows' / name
    dest.mkdir(parents=True, exist_ok=True)
    exe = dest / 'PinPian.exe'
    run('go', 'build', '-trimpath', '-buildvcs=false', '-ldflags=-s -w -H=windowsgui',
        '-o', str(exe), './launcher', GOOS='windows', GOARCH=arch, CGO_ENABLED='0')
    page = (ROOT / PAGE).read_bytes()
    data = exe.read_bytes()
    pe = struct.unpack_from('<I', data, 60)[0]
    if (data[pe:pe+4] != b'PE\0\0' or struct.unpack_from('<H', data, pe+4)[0] != machine
            or struct.unpack_from('<H', data, pe+24+68)[0] != 2 or b'.rsrc\0' not in data[:4096]
            or page not in data):
        raise RuntimeError('Invalid Windows executable or missing offline page')
    if sys.platform == 'win32' and platform.machine().lower() in (arch, name.lower()):
        run(str(exe), '--self-test', LOCALAPPDATA=str(dest/'selftest'))
    archive = ROOT / f'PinPian-Windows-{name}.zip'
    folder = archive.stem
    with zipfile.ZipFile(archive, 'w', compression=zipfile.ZIP_DEFLATED, compresslevel=9) as z:
        z.write(exe, folder+'/PinPian.exe')
        z.writestr(folder+'/'+PAGE, page)
        notes = (OFFLINE/'使用说明.txt').read_text(encoding='utf-8')
        z.writestr(folder+'/使用说明.txt', notes.replace('\n','\r\n').encode('utf-8-sig'))
        z.write(ROOT/'LICENSE',folder+'/LICENSE')
        z.write(OFFLINE/'launcher/winres/x-sys-LICENSE.txt',folder+'/x-sys-LICENSE.txt')
    with zipfile.ZipFile(archive) as z:
        if z.testzip() or z.read(folder+'/PinPian.exe') != data or z.read(folder+'/'+PAGE) != page:
            raise RuntimeError('ZIP validation failed')
    print(archive.name, archive.stat().st_size, 'bytes, OK')


if __name__ == '__main__':
    BUILD.mkdir(exist_ok=True)
    run('go','test','./editor')
    run('go','build','-trimpath','-buildvcs=false','-ldflags=-s -w','-o',str(BUILD/'editor.wasm'),
        './editor',GOOS='js',GOARCH='wasm')
    run(sys.executable,'bundle.py')
    run('go','run','github.com/tc-hib/go-winres@v0.3.3','make','--arch','amd64,arm64',cwd=OFFLINE/'launcher')
    if sys.platform in ('win32','darwin'):
        run('go','test','-count=1','./launcher')
    package('amd64','x64',0x8664)
    package('arm64','ARM64',0xaa64)
