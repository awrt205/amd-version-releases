/* Calls into plug-ins behind a guard on macOS (see guard.rs): a crash in a
   plug-in — a bad memory access, an illegal instruction, a C++ exception
   it lets out (std::terminate, then abort) — comes back to AMD+ Studio as the
   signal and the address of the instruction instead of ending the
   program. The handlers are installed before any plug-in's code is
   loaded: a plug-in that installs its own later is asked first, as it
   expects; a signal outside a guarded call goes to the handler that was
   there before (Rust's), or does what the system does by default. */

#include <pthread.h>
#include <setjmp.h>
#include <signal.h>
#include <stddef.h>
#include <string.h>
#include <sys/ucontext.h>

typedef void (*amds_body)(void *context);

/* The guard of the call running on this thread, and what stopped it. */
static __thread sigjmp_buf *amds_jump;
static __thread int amds_signal;
static __thread void *amds_where;

static struct sigaction amds_before[32];
static pthread_once_t amds_once = PTHREAD_ONCE_INIT;
static const int amds_signals[] = {SIGSEGV, SIGBUS, SIGILL, SIGFPE, SIGABRT, SIGTRAP};

/* The instruction that stopped (else the address it touched). */
static void *amds_instruction(siginfo_t *info, void *context) {
    ucontext_t *uc = (ucontext_t *)context;
#if defined(__aarch64__) || defined(__arm64__)
    if (uc != NULL && uc->uc_mcontext != NULL) {
        return (void *)uc->uc_mcontext->__ss.__pc;
    }
#elif defined(__x86_64__)
    if (uc != NULL && uc->uc_mcontext != NULL) {
        return (void *)uc->uc_mcontext->__ss.__rip;
    }
#endif
    return info != NULL ? info->si_addr : NULL;
}

static void amds_handler(int sig, siginfo_t *info, void *context) {
    sigjmp_buf *jump = amds_jump;
    if (jump != NULL) {
        amds_jump = NULL;
        amds_signal = sig;
        amds_where = amds_instruction(info, context);
        siglongjmp(*jump, 1);
    }
    struct sigaction *before = &amds_before[sig];
    if (before->sa_flags & SA_SIGINFO) {
        if (before->sa_sigaction != NULL) {
            before->sa_sigaction(sig, info, context);
            return;
        }
    } else if (before->sa_handler == SIG_IGN) {
        return;
    } else if (before->sa_handler != SIG_DFL && before->sa_handler != NULL) {
        before->sa_handler(sig);
        return;
    }
    /* The system's own action: a fault happens again on return and ends
       the program; abort's signal is raised again. */
    signal(sig, SIG_DFL);
    if (sig == SIGABRT) {
        raise(sig);
    }
}

static void amds_install(void) {
    struct sigaction sa;
    memset(&sa, 0, sizeof sa);
    sa.sa_sigaction = amds_handler;
    sa.sa_flags = SA_SIGINFO | SA_ONSTACK;
    sigemptyset(&sa.sa_mask);
    for (size_t i = 0; i < sizeof amds_signals / sizeof amds_signals[0]; i++) {
        sigaction(amds_signals[i], &sa, &amds_before[amds_signals[i]]);
    }
}

void amds_apple_guard_install(void) {
    pthread_once(&amds_once, amds_install);
}

/* `body(context)`: 0, or the signal it stopped with (the instruction's
   address in `address`). Guards nest: an inner one gives the outer back. */
unsigned long amds_apple_guarded(amds_body body, void *context, void **address) {
    sigjmp_buf jump;
    sigjmp_buf *volatile outer = amds_jump;
    amds_apple_guard_install();
    if (sigsetjmp(jump, 1) == 0) {
        amds_jump = &jump;
        body(context);
        amds_jump = outer;
        return 0;
    }
    amds_jump = outer;
    *address = amds_where;
    return (unsigned long)amds_signal;
}
