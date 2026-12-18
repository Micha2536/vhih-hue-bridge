FROM alpine:3.22
COPY --chmod=755 lease.sh /lease.sh
CMD ["udhcpc", "-f", "-i", "eth0", "-x", "hostname:vhih-hue", "-s", "/lease.sh"]
