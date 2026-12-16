"""Print the SHA256 fingerprint of a private key's public half, in the form Snowflake shows as
RSA_PUBLIC_KEY_FP (DESC USER ...). Safe to print: a fingerprint reveals nothing about the key.

    python analytics/key_fingerprint.py /tmp/dbt_key.p8
"""
import base64, hashlib, sys
from cryptography.hazmat.primitives import serialization as s

key = s.load_pem_private_key(open(sys.argv[1], "rb").read(), password=None)
der = key.public_key().public_bytes(s.Encoding.DER, s.PublicFormat.SubjectPublicKeyInfo)
print(f"{sys.argv[1]}: SHA256:{base64.b64encode(hashlib.sha256(der).digest()).decode()}")
