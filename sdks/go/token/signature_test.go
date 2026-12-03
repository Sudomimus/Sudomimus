package token

import (
	"context"
	"encoding/asn1"
	"encoding/json"
	"encoding/pem"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

type signingFixtures struct {
	VerificationTime time.Time
	Audience         string
	JWKS             ApplicationJWKS
	Cases            []struct {
		Algorithm, Kid, AccessToken, RefreshToken, WorkloadAccessToken string
	}
}

func loadSigningFixtures(t *testing.T) signingFixtures {
	t.Helper()
	data, err := os.ReadFile(filepath.Join("..", "..", "fixtures", "application-token-signatures.json"))
	if err != nil {
		t.Fatal(err)
	}
	var fixtures signingFixtures
	if err := json.Unmarshal(data, &fixtures); err != nil {
		t.Fatal(err)
	}
	return fixtures
}

func TestCoreApplicationSignatures(t *testing.T) {
	fixtures := loadSigningFixtures(t)
	verifier := NewVerifier(func(_ context.Context, anchor, kid string) (string, error) {
		if anchor != fixtures.Audience {
			return "", fmt.Errorf("unexpected application %q", anchor)
		}
		return fixtures.JWKS.PublicKeyPEM(kid)
	})
	verifier.Now = func() time.Time { return fixtures.VerificationTime }
	ctx := context.Background()
	for _, tc := range fixtures.Cases {
		t.Run(tc.Algorithm, func(t *testing.T) {
			access, err := verifier.VerifyAccessToken(ctx, tc.AccessToken)
			if err != nil {
				t.Fatal(err)
			}
			if access.Header.Algorithm != tc.Algorithm || access.Header.KeyID != tc.Kid {
				t.Fatal("unexpected protected header")
			}
			if _, err := verifier.VerifyRefreshToken(ctx, tc.RefreshToken); err != nil {
				t.Fatal(err)
			}
			if _, err := verifier.VerifyWorkloadAccessToken(ctx, tc.WorkloadAccessToken); err != nil {
				t.Fatal(err)
			}

			segments := strings.Split(tc.AccessToken, ".")
			sig := append([]byte{}, access.Signature...)
			sig[0] ^= 1
			segments[2] = b64url.EncodeToString(sig)
			_, err = verifier.VerifyAccessToken(ctx, strings.Join(segments, "."))
			assertCode(t, err, ErrInvalidSignature)
			segments[2] = b64url.EncodeToString(append(access.Signature, 0))
			_, err = verifier.VerifyAccessToken(ctx, strings.Join(segments, "."))
			assertCode(t, err, ErrInvalidSignature)

			keyPEM, err := fixtures.JWKS.PublicKeyPEM(tc.Kid)
			if err != nil {
				t.Fatal(err)
			}
			for _, other := range fixtures.Cases {
				if other.Algorithm == tc.Algorithm {
					continue
				}
				otherPEM, err := fixtures.JWKS.PublicKeyPEM(other.Kid)
				if err != nil {
					t.Fatal(err)
				}
				if access.VerifySignature(otherPEM) {
					t.Fatal("accepted wrong trusted key")
				}

				// Keep the genuine signature and signed bytes so only the
				// verifier's protected algorithm binding can reject the input.
				access.Header.Algorithm = other.Algorithm
				if access.VerifySignature(keyPEM) {
					t.Fatal("accepted conflicting algorithm")
				}
			}
			if tc.Algorithm == mlDSA44 {
				_, err := VerifyIDToken(tc.AccessToken, keyPEM, IDTokenExpectations{Now: fixtures.VerificationTime})
				assertCode(t, err, ErrInvalidSignature)
			}
		})
	}
}

func TestVerifySignatureUsesSignedAlgorithm(t *testing.T) {
	pair := generateRSAKeyPair(t)
	fixture := loadSigningFixtures(t)
	application, err := ParseAccessToken(fixture.Cases[0].AccessToken)
	if err != nil {
		t.Fatal(err)
	}
	header := application.Header
	header.Algorithm = mlDSA44
	signed := mintToken(t, header, application.Body, pair.privateKey)
	application, err = ParseAccessToken(signed)
	if err != nil {
		t.Fatal(err)
	}
	application.Header.Algorithm = rs256
	if application.VerifySignature(pair.publicPEM) {
		t.Fatal("accepted a rewritten application algorithm")
	}
	oidc, err := ParseIDToken(signed)
	if err != nil {
		t.Fatal(err)
	}
	oidc.Header.Algorithm = rs256
	if oidc.VerifySignature(pair.publicPEM) {
		t.Fatal("accepted a rewritten OIDC algorithm")
	}
}

func TestMLDSA44SPKIRejectsAlgorithmParameters(t *testing.T) {
	fixtures := loadSigningFixtures(t)
	for _, tc := range fixtures.Cases {
		if tc.Algorithm != mlDSA44 {
			continue
		}
		key, err := fixtures.JWKS.PublicKeyPEM(tc.Kid)
		if err != nil {
			t.Fatal(err)
		}
		block, _ := pem.Decode([]byte(key))
		var info subjectPublicKeyInfo
		if _, err := asn1.Unmarshal(block.Bytes, &info); err != nil {
			t.Fatal(err)
		}
		info.Algorithm.Parameters = asn1.NullRawValue
		block.Bytes, err = asn1.Marshal(info)
		if err != nil {
			t.Fatal(err)
		}
		parsed, err := ParseAccessToken(tc.AccessToken)
		if err != nil {
			t.Fatal(err)
		}
		if parsed.VerifySignature(string(pem.EncodeToMemory(block))) {
			t.Fatal("accepted ML-DSA-44 SubjectPublicKeyInfo with parameters")
		}
		return
	}
	t.Fatal("missing ML-DSA-44 fixture")
}

func TestApplicationJWKSRejectsInvalidKeysAndAmbiguousSelection(t *testing.T) {
	fixtures := loadSigningFixtures(t)
	if _, err := fixtures.JWKS.PublicKeyPEM("missing"); err == nil {
		t.Fatal("unknown kid accepted")
	} else {
		assertCode(t, err, ErrUnknownKeyID)
	}
	set := ApplicationJWKS{Keys: []ApplicationJSONWebKey{fixtures.JWKS.Keys[0], fixtures.JWKS.Keys[0]}}
	wire, err := json.Marshal(set)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := set.PublicKeyPEM(set.Keys[0].KeyID); err == nil {
		t.Fatal("duplicate kid accepted")
	}
	if err := json.Unmarshal(wire, &set); err == nil {
		t.Fatal("duplicate kid decoded")
	}
	set.Keys = nil
	for i := 0; i < 33; i++ {
		key := fixtures.JWKS.Keys[0]
		key.KeyID = fmt.Sprint(i)
		set.Keys = append(set.Keys, key)
	}
	wire, err = json.Marshal(set)
	if err != nil {
		t.Fatal(err)
	}
	if err := json.Unmarshal(wire, &set); err == nil {
		t.Fatal("oversized JWKS decoded")
	}
	if _, err := set.PublicKeyPEM("1"); err == nil {
		t.Fatal("oversized JWKS accepted")
	}
	set.Keys = set.Keys[:32]
	if _, err := set.PublicKeyPEM("1"); err != nil {
		t.Fatalf("32-key JWKS: %v", err)
	}

	for _, key := range fixtures.JWKS.Keys {
		encoded, err := json.Marshal(key)
		if err != nil {
			t.Fatal(err)
		}
		var fields map[string]string
		if err := json.Unmarshal(encoded, &fields); err != nil {
			t.Fatal(err)
		}
		invalid := map[string]string{"use": "enc", "kid": "", "alg": "none", "priv": "private", "d": "private"}
		switch key.KeyType {
		case "RSA":
			invalid["alg"], invalid["pub"], invalid["n"], invalid["e"] = mlDSA44, "", "AA", "Ag"
		case "AKP":
			invalid["alg"], invalid["n"], invalid["pub"] = rs256, "", key.PublicKey+"="
		}
		for name, value := range invalid {
			t.Run(key.KeyType+"/"+name, func(t *testing.T) {
				changed := make(map[string]string, len(fields)+1)
				for k, v := range fields {
					changed[k] = v
				}
				changed[name] = value
				raw, err := json.Marshal(changed)
				if err != nil {
					t.Fatal(err)
				}
				var bad ApplicationJSONWebKey
				if err := json.Unmarshal(raw, &bad); err == nil {
					t.Fatal("invalid key accepted")
				}
			})
		}
	}
}
