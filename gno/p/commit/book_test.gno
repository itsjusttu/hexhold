package commit

import (
	"strings"
	"testing"
)

func bookCommit(t *testing.T, b *Book, epoch, player int, orders, salt string) {
	if err := b.Commit(epoch, player, Hash(scope, epoch, player, orders, salt)); err != nil {
		t.Fatal(err.Error())
	}
}

func expectError(t *testing.T, err error, want string) {
	if err == nil || !strings.Contains(err.Error(), want) {
		t.Fatalf("error %v, want %q", err, want)
	}
}

// A book gives the same outcome as a round fed the same commitments.
func TestABookClosesLikeARound(t *testing.T) {
	b := NewBook(scope)
	r := NewRound(scope, 4)
	plays := []struct {
		player       int
		orders, salt string
		reveal       bool
	}{
		{3, "M:1:2:3:0:0", "salt-three", true},
		{1, "", "salt-one-1", true},
		{2, "B:0:2", "salt-two-2", false},
	}
	for _, p := range plays {
		bookCommit(t, &b, 4, p.player, p.orders, p.salt)
		commitTo(t, r, p.player, p.orders, p.salt)
	}
	for _, p := range plays {
		if p.reveal {
			if err := b.Reveal(4, p.player, p.orders, p.salt); err != nil {
				t.Fatal(err.Error())
			}
			r.Reveal(p.player, p.orders, p.salt)
		}
	}
	got, want := b.Close(4, []byte("world")), r.Outcome([]byte("world"))
	if string(got.Seed) != string(want.Seed) || len(got.Revealed) != 1 || got.Revealed[0].Player != 3 ||
		len(got.Forfeits) != 1 || got.Forfeits[0] != 2 {
		t.Fatalf("book outcome %+v, round outcome %+v", got, want)
	}
	if b.text != "" {
		t.Fatalf("closed epoch left %q", b.text)
	}
}

// Epochs are kept apart, and closing one leaves the next.
func TestABookKeepsEpochsApart(t *testing.T) {
	b := NewBook(scope)
	bookCommit(t, &b, 1, 1, "B:0:2", "salt-one-1")
	bookCommit(t, &b, 2, 1, "B:0:3", "salt-one-2")
	expectError(t, b.Reveal(2, 1, "B:0:2", "salt-one-1"), "do not match")
	if err := b.Reveal(1, 1, "B:0:2", "salt-one-1"); err != nil {
		t.Fatal(err.Error())
	}
	if out := b.Close(1, nil); len(out.Revealed) != 1 || out.Revealed[0].Orders != "B:0:2" {
		t.Fatalf("epoch 1: %+v", out)
	}
	if out := b.Close(2, nil); len(out.Forfeits) != 1 {
		t.Fatalf("epoch 2: %+v", out)
	}
}

func TestABookChecksLikeARound(t *testing.T) {
	b := NewBook(scope)
	expectError(t, b.Commit(1, 1, "short"), "64 hex")
	expectError(t, b.Reveal(1, 1, "", "saltsalt"), "nothing to reveal for epoch 1")
	bookCommit(t, &b, 1, 1, "B:0:2", "salt-one-1")
	bookCommit(t, &b, 1, 1, "B:0:3", "salt-one-1") // replaced before the reveal
	expectError(t, b.Reveal(1, 1, "B:0:2", "salt-one-1"), "do not match")
	expectError(t, b.Reveal(1, 1, "B:0:3", "short"), "8 to 64")
	expectError(t, b.Reveal(1, 1, "B:0:3\n", "salt-one-1"), "line breaks")
	if err := b.Reveal(1, 1, "B:0:3", "salt-one-1"); err != nil {
		t.Fatal(err.Error())
	}
	expectError(t, b.Reveal(1, 1, "B:0:3", "salt-one-1"), "already revealed")
	expectError(t, b.Commit(1, 1, Hash(scope, 1, 1, "", "salt-one-1")), "already revealed")
}

// Orders and salts may hold spaces and colons: lines are split by length.
func TestABookKeepsAnyText(t *testing.T) {
	b := NewBook(scope)
	orders, salt := "M:1:2:3:0:0;B:5:2", "a salt: with spaces"
	bookCommit(t, &b, 1, 12, orders, salt)
	bookCommit(t, &b, 1, 2, "", "salt-two-2") // 2 is a prefix of 12
	if err := b.Reveal(1, 12, orders, salt); err != nil {
		t.Fatal(err.Error())
	}
	out := b.Close(1, nil)
	if len(out.Revealed) != 1 || out.Revealed[0].Player != 12 || out.Revealed[0].Orders != orders || len(out.Forfeits) != 1 || out.Forfeits[0] != 2 {
		t.Fatalf("%+v", out)
	}
}

func TestABookDropsASeat(t *testing.T) {
	b := NewBook(scope)
	bookCommit(t, &b, 1, 1, "", "salt-one-1")
	bookCommit(t, &b, 2, 1, "", "salt-one-2")
	bookCommit(t, &b, 2, 2, "", "salt-two-2")
	b.Drop(1)
	if out := b.Close(2, nil); len(out.Forfeits) != 1 || out.Forfeits[0] != 2 {
		t.Fatalf("%+v", out)
	}
	if out := b.Close(1, nil); len(out.Forfeits) != 0 {
		t.Fatalf("%+v", out)
	}
}
