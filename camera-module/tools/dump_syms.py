from elftools.elf.elffile import ELFFile
p=r"D:\fw203\dlna_raw_mod\build\dlna_mod.elf"
with open(p,"rb") as f:
    e=ELFFile(f)
    for sec in e.iter_sections():
        if sec.name in (".data",".bss",".rodata"):
            print(sec.name,hex(sec["sh_addr"]),hex(sec["sh_size"]),sec.data()[:64].hex())
    sy=e.get_section_by_name(".symtab")
    for s in sy.iter_symbols():
        if s.name and 0<=s["st_value"]<0xb00 and s["st_info"]["type"]!="STT_SECTION":
            print(hex(s["st_value"]), s["st_size"], s["st_info"]["type"], s["st_info"]["bind"], s.name)
