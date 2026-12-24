#include <stddef.h>
#include <stdlib.h>

/*
 * Native cdylib shim.
 *
 * The Blood runtime exports blood_alloc and blood_free on
 * wasm32-unknown-unknown, where quotient_call allocates its response
 * buffer with blood_alloc so the host can release it with blood_free.
 * The native Linux cdylib has no such runtime exports, so the same names
 * are provided here as plain malloc/free to satisfy the link. They stay
 * hidden in the shared library: the packed quotient_call return value is
 * a wasm32 shape, and native hosts use the typed Blood API instead.
 * Alignment above malloc's guarantee is not supported; the engine only
 * ever requests byte alignment.
 */
void *blood_alloc(size_t n, size_t align) {
    (void)align;
    return malloc(n ? n : 1);
}

void blood_free(void *p, size_t n) {
    (void)n;
    free(p);
}
