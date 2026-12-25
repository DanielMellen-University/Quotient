#include <stddef.h>
#include <stdint.h>

/*
 * No host imports: the freestanding WASM VM exposes its current page count.
 * These functions are private link shims, called only after Blood checks
 * the complete ABI layout. Native only supports the typed Blood API.
 */
#if defined(__wasm32__)
extern unsigned char __heap_base;
uint32_t quotient_batch_pages(void) {
    return __builtin_wasm_memory_size(0);
}
uint32_t quotient_batch_heap(void) {
    return (uint32_t)(uintptr_t)&__heap_base;
}
void quotient_batch_read_expr(uint8_t *out, size_t length, uint32_t from) {
    __builtin_memcpy(out, (const void *)(uintptr_t)from, length);
}
void quotient_batch_read_xs(double *out, size_t count, uint32_t from) {
    __builtin_memcpy(out, (const void *)(uintptr_t)from, count * sizeof(double));
}
void quotient_batch_write_ys(uint32_t out, const double *values, size_t count) {
    __builtin_memcpy((void *)(uintptr_t)out, values, count * sizeof(double));
}
#else
uint32_t quotient_batch_pages(void) { return 0; }
uint32_t quotient_batch_heap(void) { return 0; }
void quotient_batch_read_expr(uint8_t *out, size_t length, uint32_t from) {
    (void)out; (void)length; (void)from;
}
void quotient_batch_read_xs(double *out, size_t count, uint32_t from) {
    (void)out; (void)count; (void)from;
}
void quotient_batch_write_ys(uint32_t out, const double *values, size_t count) {
    (void)out; (void)values; (void)count;
}
#endif
