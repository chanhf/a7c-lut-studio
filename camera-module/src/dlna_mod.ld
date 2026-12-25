/* dlna_mod.ld — DLNA RAW 模块 payload 平铺链接脚本（链接基址 0，位置无关） */
ENTRY(dlna_dlopen_entry)
SECTIONS
{
  . = 0x0;
  /* dlna_mod_on/off 只被 build 脚本按符号引用，须 KEEP */
  .text : { KEEP(*(.text.dlna_mod_on .text.dlna_mod_off)) *(.text .text.*) }
  .rodata : { KEEP(*(.rodata.dlna_slots)) *(.rodata .rodata.*) }
  .data : { *(.data .data.*) *(.sdata .sdata.*) . = ALIGN(8); }
  __bss_start = .;
  .bss (NOLOAD) : { *(.bss .bss.*) *(.sbss .sbss.*) *(COMMON) . = ALIGN(8); }
  __bss_end = .;
  /DISCARD/ : { *(.ARM.exidx*) *(.ARM.extab*) *(.comment) *(.note*) *(.eh_frame*) *(.debug*) }
}