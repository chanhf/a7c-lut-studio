from capstone import *
d=open(r"D:\fw203\dlna_raw_mod\fw\libdl-2.11.2.so","rb").read()
md=Cs(CS_ARCH_ARM,CS_MODE_THUMB)
for ins in md.disasm(d[0xbb0:0xbf0],0xbb0):
    print(f"{ins.address:04x}: {ins.bytes.hex():<10} {ins.mnemonic} {ins.op_str}")
