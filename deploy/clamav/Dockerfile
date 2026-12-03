FROM clamav/clamav:1.5@sha256:45fe5149fbee5a46509c9848ef20d0c354b7b2323c9369f285939a37cf33422a

RUN apk add --no-cache --upgrade \
  'busybox=1.37.0-r32' 'busybox-binsh=1.37.0-r32' 'ssl_client=1.37.0-r32' \
  'libcrypto3=3.5.10-r0' 'libssl3=3.5.10-r0' 'libxml2>=2.13.9-r3'

# Direct uploads allow up to 100 MiB. Match the largest accepted upload so
# INSTREAM can inspect the entire object.
# Archive expansion limits stay in place and are reported as a blocked verdict.
RUN grep -q '^TCPSocket 3310$' /etc/clamav/clamd.conf \
    && printf '\nStreamMaxLength 100M\nAlertExceedsMax yes\nConcurrentDatabaseReload no\n' >> /etc/clamav/clamd.conf
COPY deploy/clamav/healthcheck.sh /usr/local/bin/barghsa-clamav-healthcheck
RUN chmod 755 /usr/local/bin/barghsa-clamav-healthcheck
