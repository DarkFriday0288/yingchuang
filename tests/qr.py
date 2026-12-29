"""Compare every module for eight masks and variable-sized blocks with ReportLab."""
from reportlab.graphics.barcode import qrencoder as q
import json, subprocess

link = 'https://192.168.255.255:5788/play#NmW93ZQmGjwyFeYh_M1Tgg'
encrypted_link = link + '.' + '0123456789ABCDEF' * 4
code = "const fs=require('fs');eval(fs.readFileSync('src/web/qr.js','utf8')+';console.log(JSON.stringify(Array.from({length:8},(_,i)=>makeQR(process.argv[1],i))))')"
for version, value in enumerate([link, '映窗'*14, 'x'*106, encrypted_link, 'x'*152, 'x'*180, 'x'*213], 4):
    samples = json.loads(subprocess.check_output(['node','-e',code,value]))
    for mask, ours in enumerate(samples):
        encoder=q.QRCode(version, q.QRErrorCorrectLevel.M)
        encoder.addData(q.QR8bitByte(value))
        encoder.makeImpl(False, mask)
        assert len(ours)==len(encoder.modules)
        diff=[(i,j) for i,row in enumerate(ours) for j,bit in enumerate(row) if bit!=int(encoder.modules[i][j])]
        assert not diff, (version,mask,len(diff),diff[:10])
print('QR versions 4 to 10 verified with 8 masks each')
