// Offline stand-in for a failing meegle CLI used by tests.
process.stderr.write('fake meegle failure\n')
process.exit(1)
