// queue・stack・priority_queue・set（ADR-034）：queue<int> に string の変数を push
#include <iostream>
#include <queue>
#include <string>
using namespace std;
int main() {
    queue<int> q;
    string s = "a";
    q.push(s);
    return 0;
}
