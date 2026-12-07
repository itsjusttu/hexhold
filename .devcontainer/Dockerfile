FROM mcr.microsoft.com/devcontainers/base:ubuntu-24.04

# Onyx runs the same code as v1.8.1, so local tests match the chain.
ARG GO_VERSION=1.25.9
ARG GO_SHA256_AMD64=00859d7bd6defe8bf84d9db9e57b9a4467b2887c18cd93ae7460e713db774bc1
ARG GNO_VERSION=v1.8.1
ARG GNO_COMMIT=296f29ac3a70e2110bdc84c0975aa43625b31132

ENV GNOROOT=/opt/gno
ENV PATH=/usr/local/go/bin:$PATH

RUN curl -fsSL "https://go.dev/dl/go${GO_VERSION}.linux-amd64.tar.gz" -o /tmp/go.tgz \
 && echo "${GO_SHA256_AMD64}  /tmp/go.tgz" | sha256sum -c - \
 && tar -C /usr/local -xzf /tmp/go.tgz \
 && rm /tmp/go.tgz

# gno needs its source tree at runtime (stdlibs and examples), so keep the clone.
RUN git clone --depth 1 --branch "${GNO_VERSION}" https://github.com/gnolang/gno.git "${GNOROOT}" \
 && test "$(git -C "${GNOROOT}" rev-parse HEAD)" = "${GNO_COMMIT}" \
 && GOBIN=/usr/local/bin GOPATH=/tmp/gopath GOCACHE=/tmp/gocache make -C "${GNOROOT}" install \
 && rm -rf /tmp/gopath /tmp/gocache \
 && chown -R vscode:vscode "${GNOROOT}"
