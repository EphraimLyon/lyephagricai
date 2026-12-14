
FROM docker.io/library/golang:1.25-alpine AS builder

WORKDIR /app

COPY go.mod go.sum ./
RUN go mod download

COPY . .

RUN CGO_ENABLED=0 GOOS=linux go build \
    -o /booking-api ./cmd/api

FROM docker.io/library/alpine:3.21

RUN adduser -D -u 10001 appuser

COPY --from=builder /booking-api /booking-api

USER appuser

EXPOSE 8080

ENTRYPOINT ["/booking-api"]
