FROM alpine:3.20
RUN apk add --no-cache curl
COPY sync-loop.sh /sync-loop.sh
RUN chmod +x /sync-loop.sh
ENTRYPOINT ["/sync-loop.sh"]
