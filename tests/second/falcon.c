/*
 * Falcon-512 by the people who designed it, as PQClean keeps it in portable C,
 * behind three commands, so that tests/second-opinion.ts can ask it what it
 * makes of Talon's keys and signatures. Each line of input gets one of output,
 * in hex: an empty line for a failure. Tests only.
 *
 *   k              a new key pair: public, secret
 *   s <sk> <msg>   a signature
 *   v <pk> <msg> <sig>   1 or 0
 */
#include "api.h"
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#define F(name) PQCLEAN_FALCON512_CLEAN_##name

static size_t bytes(const char *hex, unsigned char *out, size_t most) {
    size_t n = hex ? strlen(hex) / 2 : 0;
    if (n > most) return 0;
    for (size_t i = 0; i < n; i++) {
        unsigned v;
        if (sscanf(hex + 2 * i, "%2x", &v) != 1) return 0;
        out[i] = (unsigned char)v;
    }
    return n;
}
static void hex(const unsigned char *data, size_t n) {
    for (size_t i = 0; i < n; i++) printf("%02x", data[i]);
}

int main(void) {
    static char line[1 << 16];
    unsigned char pk[F(CRYPTO_PUBLICKEYBYTES)], sk[F(CRYPTO_SECRETKEYBYTES)], msg[8192], sig[F(CRYPTO_BYTES)];
    while (fgets(line, sizeof line, stdin)) {
        line[strcspn(line, "\n")] = 0;
        const char *what = strtok(line, " "), *a = strtok(NULL, " "), *b = strtok(NULL, " "), *c = strtok(NULL, " ");
        size_t n = 0;
        if (what && *what == 'k') {
            if (!F(crypto_sign_keypair)(pk, sk)) { hex(pk, sizeof pk); putchar(' '); hex(sk, sizeof sk); }
        } else if (what && *what == 's') {
            size_t m = bytes(b, msg, sizeof msg);
            if (bytes(a, sk, sizeof sk) == sizeof sk && !F(crypto_sign_signature)(sig, &n, msg, m, sk)) hex(sig, n);
        } else if (what && *what == 'v') {
            size_t m = bytes(b, msg, sizeof msg);
            n = bytes(c, sig, sizeof sig);
            putchar(n && bytes(a, pk, sizeof pk) == sizeof pk && !F(crypto_sign_verify)(sig, n, msg, m, pk) ? '1' : '0');
        }
        putchar('\n');
        fflush(stdout);
    }
    return 0;
}
