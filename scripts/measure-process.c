#include <errno.h>
#include <fcntl.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/resource.h>
#include <sys/time.h>
#include <sys/types.h>
#include <sys/wait.h>
#include <time.h>
#include <unistd.h>

#ifndef O_NOFOLLOW
#define O_NOFOLLOW 0
#endif

static double monotonic_seconds(void) {
    struct timespec ts;
    if (clock_gettime(CLOCK_MONOTONIC, &ts) != 0) {
        perror("clock_gettime");
        exit(2);
    }
    return (double)ts.tv_sec + (double)ts.tv_nsec / 1000000000.0;
}

int main(int argc, char **argv) {
    if (argc < 5 || strcmp(argv[3], "--") != 0) {
        fprintf(stderr, "usage: measure-process stdout-file stderr-file -- command [args...]\n");
        return 2;
    }

    int stdout_fd = open(argv[1], O_CREAT | O_TRUNC | O_WRONLY | O_NOFOLLOW, 0600);
    if (stdout_fd < 0) {
        fprintf(stderr, "open stdout file: %s\n", strerror(errno));
        return 2;
    }
    int stderr_fd = open(argv[2], O_CREAT | O_TRUNC | O_WRONLY | O_NOFOLLOW, 0600);
    if (stderr_fd < 0) {
        fprintf(stderr, "open stderr file: %s\n", strerror(errno));
        close(stdout_fd);
        return 2;
    }

    double started = monotonic_seconds();
    pid_t pid = fork();
    if (pid < 0) {
        fprintf(stderr, "fork: %s\n", strerror(errno));
        close(stdout_fd);
        close(stderr_fd);
        return 2;
    }
    if (pid == 0) {
        if (dup2(stdout_fd, STDOUT_FILENO) < 0 || dup2(stderr_fd, STDERR_FILENO) < 0) {
            _exit(127);
        }
        close(stdout_fd);
        close(stderr_fd);
        execvp(argv[4], &argv[4]);
        _exit(127);
    }

    close(stdout_fd);
    close(stderr_fd);

    int status = 0;
    struct rusage usage;
    while (wait4(pid, &status, 0, &usage) < 0) {
        if (errno != EINTR) {
            fprintf(stderr, "wait4: %s\n", strerror(errno));
            return 2;
        }
    }
    double wall_ms = (monotonic_seconds() - started) * 1000.0;

    int exit_code = -1;
    int signal_number = 0;
    if (WIFEXITED(status)) {
        exit_code = WEXITSTATUS(status);
    } else if (WIFSIGNALED(status)) {
        signal_number = WTERMSIG(status);
        exit_code = -signal_number;
    }

    printf(
        "{\"wallMs\":%.3f,\"userCpuMs\":%.3f,\"systemCpuMs\":%.3f,\"maxRssKiB\":%ld,\"exitCode\":%d,\"signal\":%d}\n",
        wall_ms,
        (double)usage.ru_utime.tv_sec * 1000.0 + (double)usage.ru_utime.tv_usec / 1000.0,
        (double)usage.ru_stime.tv_sec * 1000.0 + (double)usage.ru_stime.tv_usec / 1000.0,
        usage.ru_maxrss,
        exit_code,
        signal_number
    );
    return 0;
}
