/* Calls into OpenFX plug-ins under Windows' structured exception handling:
   a crash in a plug-in (an access violation, a C++ exception it lets out,
   a stack overflow) comes back to AMD+ Studio as the exception's code and
   address instead of ending the program. See guard.rs. */

#include <malloc.h>
#include <windows.h>

typedef int (*amds_entry)(const char *action, const void *handle, void *in_args, void *out_args);
typedef void (*amds_thread)(unsigned int index, unsigned int max, void *arg);
typedef int (*amds_count)(void);
typedef void *(*amds_get)(int nth);

/* What crashed: the exception's code and the instruction's address. */
typedef struct amds_crash {
    unsigned long code;
    void *address;
} amds_crash;

static int amds_noted(EXCEPTION_POINTERS *info, amds_crash *crash) {
    crash->code = info->ExceptionRecord->ExceptionCode;
    crash->address = info->ExceptionRecord->ExceptionAddress;
    return EXCEPTION_EXECUTE_HANDLER;
}

/* After a stack overflow the guard page has to be put back for the next. */
static unsigned long amds_caught(const amds_crash *crash, void **address) {
    if (crash->code == EXCEPTION_STACK_OVERFLOW) {
        _resetstkoflw();
    }
    *address = crash->address;
    return crash->code == 0 ? 1 : crash->code;
}

/* A plug-in's entry point for `action`: 0 and its status in `status`, or
   the code of the exception it crashed with (its address in `address`). */
unsigned long amds_ofx_guarded_entry(amds_entry f, const char *action, const void *handle,
                                   void *in_args, void *out_args, int *status,
                                   void **address) {
    amds_crash crash = {0, 0};
    __try {
        *status = f(action, handle, in_args, out_args);
    } __except (amds_noted(GetExceptionInformation(), &crash)) {
        return amds_caught(&crash, address);
    }
    return 0;
}

/* A binary's function counting its plug-ins: 0 and their number in `n`, or
   the code of the exception it crashed with (its address in `address`). */
unsigned long amds_ofx_guarded_count(amds_count f, int *n, void **address) {
    amds_crash crash = {0, 0};
    __try {
        *n = f();
    } __except (amds_noted(GetExceptionInformation(), &crash)) {
        return amds_caught(&crash, address);
    }
    return 0;
}

/* A binary's function giving its plug-in `nth`: 0 and the plug-in in
   `plugin`, or the code of the exception it crashed with (its address in
   `address`). */
unsigned long amds_ofx_guarded_get(amds_get f, int nth, void **plugin, void **address) {
    amds_crash crash = {0, 0};
    __try {
        *plugin = f(nth);
    } __except (amds_noted(GetExceptionInformation(), &crash)) {
        return amds_caught(&crash, address);
    }
    return 0;
}

/* A thread function a plug-in gave the multi-thread suite: 0, or the code
   of the exception it crashed with (its address in `address`). */
unsigned long amds_ofx_guarded_thread(amds_thread f, unsigned int index, unsigned int max, void *arg,
                                    void **address) {
    amds_crash crash = {0, 0};
    __try {
        f(index, max, arg);
    } __except (amds_noted(GetExceptionInformation(), &crash)) {
        return amds_caught(&crash, address);
    }
    return 0;
}
