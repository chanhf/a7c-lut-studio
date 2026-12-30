from capstone import *
from elftools.elf.elffile import ELFFile
elf=r"D:\fw203\dlna_raw_mod\build\dlna_mod.elf"
pay=open(r"D:\fw203\dlna_raw_mod\build\dlna_mod.bin","rb").read()
syms={}
with open(elf,"rb") as f:
    e=ELFFile(f)
    for s in e.get_section_by_name(".symtab").iter_symbols():
        if s.name and s["st_value"]:
            syms[s.name]=s["st_value"]&~1
print({k:hex(v) for k,v in syms.items() if k.startswith("dlna_") or k in ("__bss_start","__bss_end")})
md=Cs(CS_ARCH_ARM,CS_MODE_THUMB)
def dump(name,n=56):
    a=syms[name]
    print("====",name,hex(a))
    for i,ins in enumerate(md.disasm(pay[a:a+n],a)):
        print(f"  {ins.address:04x}: {ins.bytes.hex():<10} {ins.mnemonic} {ins.op_str}")
dump("dlna_dlopen_entry",40)
dump("dlna_dlopen_after",20)
dump("dlna_mod_on",10)
dump("dlna_mod_off",10)
